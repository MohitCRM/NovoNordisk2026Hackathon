"""
generate_alerts.py
-------------------
Turns the pipeline's per-horizon forecast (lgbm_forecast_results.csv)
and root-cause summary (risk_summary.csv, from summarize_risk.py) into
formal alert objects matching this schema:

    {
      "alert_id": "uuid",
      "product_country_id": "brand|platform|pack|strength|category::country",
      "week_generated": "2026-W36",
      "band": "understock | stockout_risk | healthy | overstock",
      "direction": "understocking | overstocking",
      "weeks_until_breach": 4.8,
      "confidence_tier": "soft | firm | critical",
      "trigger_source": "forecast_persistence | anomaly_shock",
      "status": "new | ongoing | escalated | resolved",
      "forecast_version": "v2026-W35-run3"
    }

Only series that breach (band != healthy) at some point in the 8-week
forecast horizon get an alert -- healthy series produce no alert, same
as summarize_risk.py's "at_risk_in_horizon" filter.

ASSUMPTIONS (the exact rules for confidence_tier / trigger_source
weren't specified beyond the enum values, so these are documented
guesses -- tune the constants below once you see real alerts):

  weeks_until_breach (fractional):
    Interpolated linearly between the last known-healthy horizon (or
    "now", horizon 0, using ACTUAL current Inventory/Demand -- not a
    prediction) and the first breaching horizon, based on where the
    Days-On-Hand trajectory crosses the relevant safety-stock boundary.

  confidence_tier:
    "critical" if the breach is imminent (<=2 weeks out) OR persists
      across >=75% of the remaining forecast horizons after it starts
    "firm"     if imminent-ish (<=5 weeks) OR persists >=50% of the
      remaining horizons
    "soft"     otherwise (a single-horizon blip, further out)

  trigger_source:
    "anomaly_shock"        if root_cause in {demand_spike, external_demand_shock}
    "forecast_persistence" for every other root_cause (supply_shortfall,
      po_conversion_failure, pipeline_bottleneck, chronic_undersupply,
      undetermined) -- these are structural/trend-driven, not a sudden spike

  status (requires state across runs -- persisted in alert_state.json):
    "new"       -- product_country_id has no active alert from the last run
    "ongoing"   -- same band and confidence_tier as last run
    "escalated" -- band or confidence_tier got worse since last run
    "resolved"  -- was active last run, no longer breaching this run
                   (emitted once, then dropped from state)
    alert_id is stable across new/ongoing/escalated for the same
    product_country_id (reused from state), so you can track one
    alert's lifecycle across runs.

Usage:
    python generate_alerts.py
    python generate_alerts.py --forecast_input lgbm_forecast_results.csv \\
        --summary_input risk_summary.csv

Output:
    alerts.json          -- list of alert objects (the schema above)
    alerts.csv           -- same data, flat, for spreadsheet review
    alert_state.json      -- internal state file for cross-run status
                              tracking. Don't hand-edit; delete it to
                              reset all alerts to "new" on the next run.
"""
import argparse
import json
import uuid
from pathlib import Path

import numpy as np
import pandas as pd

KEY = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']

STATE_FILE = 'alert_state.json'

# --- confidence_tier thresholds (see module docstring) ---
CRITICAL_WEEKS = 2
FIRM_WEEKS = 5
CRITICAL_PERSISTENCE = 0.75
FIRM_PERSISTENCE = 0.50

# root causes treated as sudden/anomalous vs structural/persistent
ANOMALY_ROOT_CAUSES = {'demand_spike', 'external_demand_shock'}

# band severity ranking, used to decide "escalated" (band got worse)
BAND_SEVERITY = {'healthy': 0, 'understock': 1, 'overstock': 1, 'stockout_risk': 2}
CONFIDENCE_SEVERITY = {'soft': 0, 'firm': 1, 'critical': 2}


def product_country_id(row):
    return f"{row['Product Group']}::{row['Country']}"


def interpolate_breach(horizon_rows, current_doh, current_safety):
    """
    horizon_rows: DataFrame for one series, one row per horizon 1..8,
    sorted by horizon, with columns forecast_days_on_hand,
    assumed_safety_stock_days, band, horizon.

    Returns (weeks_until_breach: float, breach_row) for the FIRST
    horizon where band != 'healthy', interpolating a fractional week
    between the previous point (horizon 0 = now, using actual DOH) and
    the breaching horizon based on where DOH crosses the boundary that
    defines that band.
    """
    breach_idx = horizon_rows.index[horizon_rows['band'] != 'healthy']
    if len(breach_idx) == 0:
        return None, None
    breach_row = horizon_rows.loc[breach_idx[0]]
    h = breach_row['horizon']

    prev_doh = current_doh
    if h > 1:
        prev_row = horizon_rows[horizon_rows['horizon'] == h - 1]
        if len(prev_row):
            prev_doh = prev_row.iloc[0]['forecast_days_on_hand']
    prev_week = h - 1

    safety = breach_row['assumed_safety_stock_days']
    doh_now = breach_row['forecast_days_on_hand']

    if breach_row['band'] == 'overstock':
        boundary = 3.0 * safety
    else:  # understock or stockout_risk -- crossed downward through 1.0x safety
        boundary = 1.0 * safety

    denom = prev_doh - doh_now
    if pd.isna(prev_doh) or denom == 0:
        frac = 1.0
    else:
        frac = (prev_doh - boundary) / denom
        frac = min(max(frac, 0.0), 1.0)

    weeks_until_breach = round(prev_week + frac, 1)
    return weeks_until_breach, breach_row


def compute_confidence_tier(weeks_until_breach, horizon_rows, breach_horizon):
    """Persistence = fraction of horizons from the breach point onward
    that are still non-healthy (a sustained signal, not a one-week blip)."""
    remaining = horizon_rows[horizon_rows['horizon'] >= breach_horizon]
    persistence = (remaining['band'] != 'healthy').mean() if len(remaining) else 0.0

    if weeks_until_breach <= CRITICAL_WEEKS or persistence >= CRITICAL_PERSISTENCE:
        return 'critical'
    if weeks_until_breach <= FIRM_WEEKS or persistence >= FIRM_PERSISTENCE:
        return 'firm'
    return 'soft'


def build_alerts(forecast_df, summary_df, week_generated, forecast_version):
    root_cause_lookup = summary_df.set_index(KEY)['root_cause'].to_dict()

    alerts = []
    for keys, group in forecast_df.groupby(KEY, sort=False):
        group = group.sort_values('horizon')
        current_doh = group['current_days_on_hand'].iloc[0]
        current_safety = group['assumed_safety_stock_days'].iloc[0]

        weeks_until_breach, breach_row = interpolate_breach(group, current_doh, current_safety)
        if breach_row is None:
            continue  # stays healthy for the whole horizon -- no alert

        band = breach_row['band']
        direction = 'understocking' if band in ('understock', 'stockout_risk') else 'overstocking'
        confidence_tier = compute_confidence_tier(weeks_until_breach, group, breach_row['horizon'])

        row_dict = dict(zip(KEY, keys))
        root_cause = root_cause_lookup.get(keys, 'undetermined')
        trigger_source = 'anomaly_shock' if root_cause in ANOMALY_ROOT_CAUSES else 'forecast_persistence'

        alerts.append({
            'product_country_id': product_country_id(row_dict),
            'week_generated': week_generated,
            'band': band,
            'direction': direction,
            'weeks_until_breach': weeks_until_breach,
            'confidence_tier': confidence_tier,
            'trigger_source': trigger_source,
            'forecast_version': forecast_version,
            # not in the required schema, but kept -- useful context
            # for the demo without breaking anything that reads the
            # required fields
            'root_cause': root_cause,
            '_region': row_dict['Region'], '_brand': row_dict['Brand'],
            '_country': row_dict['Country'], '_mrp': row_dict['MRP'],
            '_product_group': row_dict['Product Group'],
        })

    return pd.DataFrame(alerts)


def load_state():
    p = Path(STATE_FILE)
    if not p.exists():
        return {'run_counter': 0, 'active_alerts': {}}
    with open(p) as f:
        return json.load(f)


def save_state(state):
    with open(STATE_FILE, 'w') as f:
        json.dump(state, f, indent=2)


def apply_status_and_ids(alerts_df, state):
    """Assigns alert_id + status by comparing against the previous run's
    active_alerts (keyed by product_country_id). Mutates and returns a
    dict of resolved alerts (previously active, not in this run) too."""
    prev_active = state.get('active_alerts', {})
    seen_ids = set()
    alert_ids, statuses = [], []

    for _, row in alerts_df.iterrows():
        pcid = row['product_country_id']
        prev = prev_active.get(pcid)
        if prev is None:
            alert_id = str(uuid.uuid4())
            status = 'new'
        else:
            alert_id = prev['alert_id']
            got_worse = (
                BAND_SEVERITY.get(row['band'], 0) > BAND_SEVERITY.get(prev['band'], 0)
                or CONFIDENCE_SEVERITY.get(row['confidence_tier'], 0)
                   > CONFIDENCE_SEVERITY.get(prev['confidence_tier'], 0)
            )
            status = 'escalated' if got_worse else 'ongoing'
        alert_ids.append(alert_id)
        statuses.append(status)
        seen_ids.add(pcid)

    alerts_df = alerts_df.copy()
    alerts_df['alert_id'] = alert_ids
    alerts_df['status'] = statuses

    resolved_pcids = set(prev_active.keys()) - seen_ids
    resolved_rows = []
    for pcid in resolved_pcids:
        prev = prev_active[pcid]
        resolved_rows.append({
            'alert_id': prev['alert_id'], 'product_country_id': pcid,
            'week_generated': state.get('last_week_generated'),
            'band': prev['band'], 'direction': prev.get('direction'),
            'weeks_until_breach': None, 'confidence_tier': prev['confidence_tier'],
            'trigger_source': prev.get('trigger_source'),
            'forecast_version': prev.get('forecast_version'),
            'status': 'resolved', 'root_cause': prev.get('root_cause'),
        })

    new_active = {
        row['product_country_id']: {
            'alert_id': row['alert_id'], 'band': row['band'],
            'direction': row['direction'], 'confidence_tier': row['confidence_tier'],
            'trigger_source': row['trigger_source'], 'forecast_version': row['forecast_version'],
            'root_cause': row['root_cause'],
        }
        for _, row in alerts_df.iterrows()
    }

    return alerts_df, pd.DataFrame(resolved_rows), new_active


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--forecast_input', type=str, default='lgbm_forecast_results.csv')
    parser.add_argument('--summary_input', type=str, default='risk_summary.csv')
    args = parser.parse_args()

    forecast_df = pd.read_csv(args.forecast_input, parse_dates=['week_start'])
    summary_df = pd.read_csv(args.summary_input)

    last_week = forecast_df['week_start'].min() - pd.Timedelta(weeks=1)
    iso = last_week.isocalendar()
    week_generated = f"{iso.year}-W{iso.week:02d}"

    state = load_state()
    state['run_counter'] = state.get('run_counter', 0) + 1
    forecast_version = f"v{week_generated}-run{state['run_counter']}"

    alerts_df = build_alerts(forecast_df, summary_df, week_generated, forecast_version)
    alerts_df, resolved_df, new_active = apply_status_and_ids(alerts_df, state)

    state['active_alerts'] = new_active
    state['last_week_generated'] = week_generated
    save_state(state)

    schema_cols = ['alert_id', 'product_country_id', 'week_generated', 'band',
                   'direction', 'weeks_until_breach', 'confidence_tier',
                   'trigger_source', 'status', 'forecast_version', 'root_cause']
    full_df = pd.concat([alerts_df[schema_cols], resolved_df.reindex(columns=schema_cols)],
                         ignore_index=True)

    full_df.to_csv('alerts.csv', index=False)
    with open('alerts.json', 'w') as f:
        json.dump(full_df.to_dict(orient='records'), f, indent=2, default=str)

    print(f'Forecast version: {forecast_version}')
    print(f'Wrote {len(alerts_df)} active alerts + {len(resolved_df)} resolved to alerts.json / alerts.csv')
    print('\nBy status:')
    print(full_df['status'].value_counts())
    print('\nBy confidence_tier (active only):')
    print(alerts_df['confidence_tier'].value_counts())
    print('\nBy trigger_source (active only):')
    print(alerts_df['trigger_source'].value_counts())


if __name__ == '__main__':
    main()
