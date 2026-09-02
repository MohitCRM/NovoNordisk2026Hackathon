"""
Step 3 (optional): Turn lgbm_forecast_results.csv into a hackathon-ready
"Corridor Alert" summary with root-cause diagnosis and a concrete
recommendation per at-risk series:
  - one row per series with the EARLIEST predicted corridor breach
  - a root_cause from a 7-rule priority tree (region-wide demand shock,
    demand spike, supply shortfall, PO conversion failure, pipeline
    bottleneck, chronic undersupply, or undetermined)
  - a recommendation: escalate / hold / reorder (with a newsvendor
    quantity) / transfer (for overstock, if a deficit country in the
    same region+product line is found)
  - risk counts by Region / Brand
  - a top-N highest-risk list (soonest predicted breach first)

Usage:
    python summarize_risk.py
    python summarize_risk.py --top 50 --service_level 0.95

Output:
    risk_summary.csv       (one row per series)
    top_risk_list.csv      (top-N soonest-to-breach series)

Root cause priority (first match wins -- see diagnose_root_cause_vectorized):
    1. external_demand_shock -- region-wide breadth check: >X% of
       product-countries in the same Region show |demand Z| > 2.5 this
       week. Systemic, not SKU-specific -- takes priority over #2.
    2. demand_spike -- this series' own demand is far above its recent
       baseline (Z > 2.5), but not part of a regional pattern.
    3. supply_shortfall -- Total Supply is well below its own trailing
       8-week average (a "planned supply" proxy -- see NOTE below).
    4. po_conversion_failure -- Unconfirmed Orders is large relative to
       this product's own recent baseline AND not decreasing
       week-over-week (stuck, not converting).
    5. pipeline_bottleneck -- Packed/Ready-for-ship backlog is present
       and In-transit Orders isn't growing (not converting downstream).
    6. chronic_undersupply -- Inventory Movement has been negative in
       most of the last 8 known weeks, with no single-week trigger above.
    7. undetermined -- default fallback, flagged for manual review.

NOTE on assumptions: the source data has no explicit "planned/forecasted
supply" column and LightGBM's point predictions carry no native
uncertainty estimate. Supply shortfall uses each series' own trailing
8-week average Total Supply as the "plan," and the demand Z-score /
newsvendor sigma both use the Demand For Week_rollstd8 feature already
built by build_features.py. These are reasonable proxies given what's
in the export, not values from an actual planning system -- swap in
real ones if/when you have them.
"""
import argparse
import numpy as np
import pandas as pd
from scipy.stats import norm

KEY = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']
BREADTH_Z_THRESHOLD = 2.5   # rule 1: per-series Z used to test regional breadth
DEMAND_SPIKE_Z = 2.0        # rule 2: this series' own demand vs its baseline
PIPELINE_BACKLOG_MULT = 1.5  # rule 5: "large" = 1.5x this series' normal packed+ready level
PO_BACKLOG_MULT = 1.5        # rule 4: "large" = 1.5x this series' normal unconfirmed-orders level


def diagnose_root_cause_vectorized(df, supply_shortfall_ratio=0.8):
    """Vectorized 7-rule root cause tree. Returns an array of labels,
    same length/order as df. First matching rule wins (numpy.select
    preserves the priority order of `conditions`)."""
    unconfirmed = df['Unconfirmed Orders'].fillna(0)
    unconfirmed_lag1 = df['Unconfirmed Orders_lag1_diag'].fillna(0)
    unconfirmed_baseline = df['Unconfirmed Orders_rollmean8_diag']
    packed = df['Packed Orders'].fillna(0)
    ready = df['Ready for ship Orders'].fillna(0)
    packed_ready_baseline = df['PackedReady_rollmean8_diag']
    in_transit = df['In-transit Orders'].fillna(0)
    in_transit_lag1 = df['In-transit Orders_lag1_diag'].fillna(0)
    total_supply = df['Total Supply'].fillna(0)
    planned_supply = df['Total Supply_rollmean8_diag']
    z = df['demand_z']
    region_shock = df['region_shock_flag'].fillna(False).astype(bool)
    chronic = df['chronic_undersupply_flag'].fillna(False).astype(bool)

    cond_shock = region_shock & (z.abs() > BREADTH_Z_THRESHOLD)
    cond_spike = z > DEMAND_SPIKE_Z  # one-sided: unexpectedly HIGH demand
    cond_supply_short = planned_supply.notna() & (total_supply < supply_shortfall_ratio * planned_supply)
    # "large" unconfirmed-order backlog = well above this product's own
    # normal level, not compared to Confirmed Orders (that column runs
    # ~10x higher by construction in this data, so it never fired)
    cond_po_stuck = (
        unconfirmed_baseline.notna()
        & (unconfirmed > PO_BACKLOG_MULT * unconfirmed_baseline)
        & (unconfirmed >= unconfirmed_lag1)
    )
    # "large" packed/ready backlog = well above this series' own normal
    # level, not just nonzero -- a bare >0 test fired on almost every
    # series and over-attributed pipeline_bottleneck
    cond_pipeline = (
        packed_ready_baseline.notna()
        & ((packed + ready) > PIPELINE_BACKLOG_MULT * packed_ready_baseline)
        & (in_transit <= in_transit_lag1)
    )
    cond_chronic = chronic

    conditions = [cond_shock, cond_spike, cond_supply_short, cond_po_stuck, cond_pipeline, cond_chronic]
    choices = [
        'external_demand_shock', 'demand_spike', 'supply_shortfall',
        'po_conversion_failure', 'pipeline_bottleneck', 'chronic_undersupply',
    ]
    return np.select(conditions, choices, default='undetermined')


def newsvendor_reorder_qty(forecast_demand_weekly, sigma_weekly, lead_time_weeks,
                            current_forecast_inventory, service_level=0.95):
    """Standard newsvendor quantity: target stock to cover `lead_time_weeks`
    at the given service level, minus what's already forecast to be on
    hand. lead_time_weeks = the forecast horizon (h) at which the breach
    occurs -- i.e. "enough to get you safely to the week this breaks."
    """
    lead_time_weeks = np.maximum(np.asarray(lead_time_weeks, dtype=float), 1)
    mu_lt = forecast_demand_weekly * lead_time_weeks
    sigma_lt = sigma_weekly.fillna(0) * np.sqrt(lead_time_weeks)
    z = norm.ppf(service_level)
    target_stock = mu_lt + z * sigma_lt
    qty = target_stock - current_forecast_inventory
    return np.clip(qty, 0, None)


def find_transfer_candidates(df):
    """For every overstock row, look for a same-Region/Brand/MRP/Product
    Group row in a DIFFERENT country, at the SAME forecast week, that is
    understock or stockout -- a matching product line that could
    actually use the surplus. Picks the most urgent (lowest DOH)
    candidate per overstock row."""
    deficit = df[df['band'].isin(['understock', 'stockout_risk'])][
        ['Region', 'Brand', 'MRP', 'Product Group', 'Country', 'week_start',
         'forecast_days_on_hand', 'band']
    ].rename(columns={
        'Country': 'candidate_country', 'forecast_days_on_hand': 'candidate_doh',
        'band': 'candidate_band',
    })

    overstock = df[df['band'] == 'overstock'][
        ['Region', 'Brand', 'Country', 'MRP', 'Product Group', 'week_start']
    ].copy()
    if overstock.empty or deficit.empty:
        overstock['candidate_country'] = pd.NA
        overstock['candidate_doh'] = np.nan
        overstock['candidate_band'] = pd.NA
        return overstock

    merged = overstock.merge(
        deficit, on=['Region', 'Brand', 'MRP', 'Product Group', 'week_start'], how='left'
    )
    merged = merged[(merged['candidate_country'].isna()) | (merged['candidate_country'] != merged['Country'])]
    merged = merged.sort_values('candidate_doh')
    best = merged.groupby(
        ['Region', 'Brand', 'Country', 'MRP', 'Product Group', 'week_start'], as_index=False
    ).first()
    return best[['Region', 'Brand', 'Country', 'MRP', 'Product Group', 'week_start',
                 'candidate_country', 'candidate_doh', 'candidate_band']]


def build_recommendation(df, service_level=0.95):
    """Attach root_cause, reorder_qty, and a final recommendation string
    to every row, following the priority order:
      1. band == overstock (regardless of cause) -> transfer or hold
      2. root_cause == po_conversion_failure -> escalate (unblock, don't reorder)
      3. root_cause == pipeline_bottleneck -> escalate (expedite)
      4. root_cause == external_demand_shock -> hold, human review
      5. root_cause in {demand_spike, chronic_undersupply, supply_shortfall} -> reorder
      6. default -> monitor
    """
    df = df.copy()
    transfer_lookup = find_transfer_candidates(df)
    df = df.merge(
        transfer_lookup, on=['Region', 'Brand', 'Country', 'MRP', 'Product Group', 'week_start'],
        how='left',
    )

    qty = newsvendor_reorder_qty(
        df['forecast_demand'], df['Demand For Week_rollstd8'], df['horizon'],
        df['forecast_inventory'], service_level=service_level,
    )
    df['reorder_qty'] = np.round(qty).astype('Int64')

    is_overstock = df['band'] == 'overstock'
    has_transfer = df['candidate_country'].notna()

    rec_transfer = (
        'transfer: send surplus to ' + df['candidate_country'].astype(str)
        + ' (DOH ' + df['candidate_doh'].round(1).astype(str)
        + ', ' + df['candidate_band'].astype(str) + ')'
    )
    rec_hold_promo = 'hold: no deficit country found nearby -- consider demand-side promo'
    rec_po = 'escalate: follow up on ' + df['Unconfirmed Orders'].fillna(0).astype(int).astype(str) + ' unconfirmed orders'
    rec_pipeline = 'escalate: expedite packed/ready orders stuck in transit'
    rec_shock = 'hold: route to human review, suppress auto-reorder'
    rec_reorder = 'reorder: ' + df['reorder_qty'].astype(str) + f' units (newsvendor, {service_level:.0%} service level)'
    rec_monitor = 'monitor: no clear driver identified, review manually'

    conditions = [
        is_overstock & has_transfer,
        is_overstock & ~has_transfer,
        df['root_cause'] == 'po_conversion_failure',
        df['root_cause'] == 'pipeline_bottleneck',
        df['root_cause'] == 'external_demand_shock',
        df['root_cause'].isin(['demand_spike', 'chronic_undersupply', 'supply_shortfall']),
    ]
    choices = [rec_transfer, rec_hold_promo, rec_po, rec_pipeline, rec_shock, rec_reorder]
    df['recommendation'] = np.select(conditions, choices, default=rec_monitor)
    return df


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--top', type=int, default=50)
    parser.add_argument('--input', type=str, default='lgbm_forecast_results.csv')
    parser.add_argument('--service_level', type=float, default=0.95,
                         help='Target service level for newsvendor reorder quantity (0-1).')
    parser.add_argument('--supply_shortfall_ratio', type=float, default=0.8,
                         help='Flag supply_shortfall when Total Supply < this fraction of its '
                              '8-week rolling average.')
    args = parser.parse_args()

    df = pd.read_csv(args.input, parse_dates=['week_start'])
    key = KEY

    df['root_cause'] = diagnose_root_cause_vectorized(df, supply_shortfall_ratio=args.supply_shortfall_ratio)
    df = build_recommendation(df, service_level=args.service_level)

    # 1. Any row that isn't healthy counts as a breach
    breached = df[df['band'] != 'healthy'].sort_values('week_start')

    # 2. Earliest breach per series, with the diagnosis attached to that
    #    specific breach row
    first_breach = breached.groupby(key, as_index=False).first()
    first_breach = first_breach.rename(columns={'week_start': 'first_breach_week'})

    all_series = df[key].drop_duplicates()
    summary = all_series.merge(
        first_breach[key + ['first_breach_week', 'horizon', 'band', 'root_cause',
                             'reorder_qty', 'recommendation']],
        on=key, how='left',
    )
    summary['at_risk_in_horizon'] = summary['first_breach_week'].notna()

    # 3. weeks_until_breach = weeks between the breach week and the
    #    earliest week_start present in the forecast horizon
    min_week = df['week_start'].min()
    summary['weeks_until_breach'] = (
        (summary['first_breach_week'] - min_week).dt.days // 7
    ).astype('Int64')

    summary = summary.sort_values('first_breach_week')
    summary.to_csv('risk_summary.csv', index=False)
    print(f'Wrote risk_summary.csv ({len(summary)} series)')
    print(f"  At-risk series in forecast horizon: {summary['at_risk_in_horizon'].sum()} "
          f"of {len(summary)} ({summary['at_risk_in_horizon'].mean():.1%})")

    # 4/5. Final top-N output: keys + band + timing + root cause + recommendation
    top_cols = key + ['band', 'weeks_until_breach', 'root_cause', 'recommendation']
    top = summary[summary['at_risk_in_horizon']].head(args.top)
    top[top_cols].to_csv('top_risk_list.csv', index=False)
    print(f'Wrote top_risk_list.csv (top {len(top)} soonest-to-breach series)')

    print('\nBy Region (# series at risk):')
    print(summary.groupby('Region')['at_risk_in_horizon'].sum().sort_values(ascending=False))

    print('\nBy Brand (# series at risk):')
    print(summary.groupby('Brand')['at_risk_in_horizon'].sum().sort_values(ascending=False))

    print('\nRoot cause breakdown (at-risk series):')
    print(summary.loc[summary['at_risk_in_horizon'], 'root_cause'].value_counts())

    print('\nRecommendation breakdown (at-risk series):')
    rec_kind = summary.loc[summary['at_risk_in_horizon'], 'recommendation'].str.split(':').str[0]
    print(rec_kind.value_counts())


if __name__ == '__main__':
    main()