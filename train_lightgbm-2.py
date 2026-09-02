"""
Step 3b (LightGBM path): train global, per-horizon LightGBM models for
Demand and Inventory, backtest them on held-out weeks (same idea as
validate_backtest.py, but for LightGBM instead of Prophet), and print
comparable WAPE numbers so you can directly compare the two approaches.

Requires features.parquet from build_features.py.

Usage:
    python train_lightgbm.py                 # backtest only (default)
    python train_lightgbm.py --forecast       # also train on ALL data and
                                                 produce the real future forecast

Output (always):
    lgbm_backtest_details.csv / lgbm_backtest_summary.csv
    Console printout of overall WAPE (directly comparable to
    validate_backtest.py's output)

Output (with --forecast):
    lgbm_forecast_results.csv -- one row per series per forecast horizon,
    with:
      - forecast_demand / forecast_inventory / forecast_days_on_hand
      - band: stockout / understock / healthy / overstock (DOH vs
        Safety Stock Days)
      - a set of diagnostic columns describing THIS WEEK's known state
        (not predictions) -- Unconfirmed/Confirmed/Packed/Ready/
        In-transit orders, week-over-week trends, a demand Z-score vs
        each series' own baseline, a region-wide demand "shock" flag,
        and a chronic-undersupply flag. summarize_risk.py consumes
        these to run the 7-rule root cause tree and build
        recommendations -- this script does not diagnose anything
        itself, it just carries the signals through.
"""
import argparse
import numpy as np
import pandas as pd
import lightgbm as lgb

KEY = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']
CAT_COLS = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']

# thresholds for the DOH-vs-safety-stock band (unchanged concept, just
# lowercase labels to match the recommendation spec's "band" naming)
BAND_CONDITIONS_RATIOS = (0.8, 1.0, 3.0)


def get_feature_cols(df):
    exclude = {'week_start'}
    exclude |= {c for c in df.columns if c.startswith('target_')}
    return [c for c in df.columns if c not in exclude]


def wape(actual, predicted):
    actual = np.asarray(actual, dtype=float)
    predicted = np.asarray(predicted, dtype=float)
    denom = np.sum(np.abs(actual))
    return np.sum(np.abs(actual - predicted)) / denom * 100 if denom > 0 else np.nan


def mae_rmse(actual, predicted):
    actual = np.asarray(actual, dtype=float)
    predicted = np.asarray(predicted, dtype=float)
    mae = np.mean(np.abs(actual - predicted))
    rmse = np.sqrt(np.mean((actual - predicted) ** 2))
    return mae, rmse


LGBM_PARAMS = dict(
    objective='regression',
    metric='mae',
    n_estimators=300,
    learning_rate=0.05,
    num_leaves=63,
    min_child_samples=30,
    subsample=0.8,
    colsample_bytree=0.8,
    verbosity=-1,
    n_jobs=-1,
)


def train_one_horizon(train_df, feature_cols, target_col):
    train_rows = train_df.dropna(subset=[target_col])
    X = train_rows[feature_cols]
    y = train_rows[target_col]
    
    models = {}
    for alpha, name in [(0.1, 'lower'), (0.5, 'point'), (0.9, 'upper')]:
        params = LGBM_PARAMS.copy()
        params['objective'] = 'quantile'
        params['alpha'] = alpha
        if 'metric' in params:
            del params['metric']
        model = lgb.LGBMRegressor(**params)
        model.fit(X, y, categorical_feature=CAT_COLS)
        models[name] = model
    return models


def backtest(feat_df, max_horizon, test_frac):
    n_weeks = feat_df['week_start'].nunique()
    all_weeks = sorted(feat_df['week_start'].unique())
    week_to_idx = {w: i for i, w in enumerate(all_weeks)}
    test_n = max(1, round(n_weeks * test_frac))
    train_anchor_weeks = all_weeks[: n_weeks - test_n]
    last_train_week = train_anchor_weeks[-1]

    print(f'Total weeks: {n_weeks} | Held-out test weeks: {test_n} | '
          f'Last training-anchor week: {last_train_week.date()}')

    feature_cols = get_feature_cols(feat_df)
    train_df = feat_df[feat_df['week_start'] <= last_train_week]

    detail_chunks = []
    summary_by_h = []

    for h in range(1, max_horizon + 1):
        d_target = f'target_demand_h{h}'
        s_target = f'target_supply_h{h}'

        d_models = train_one_horizon(train_df, feature_cols, d_target)
        s_models = train_one_horizon(train_df, feature_cols, s_target)

        # rows whose target (h weeks ahead) lands within the held-out window
        eval_rows = train_df.dropna(subset=[d_target, s_target]).copy()
        target_week_index = eval_rows['week_start'].map(week_to_idx) + h
        in_test = target_week_index >= (n_weeks - test_n)
        eval_rows = eval_rows[in_test]
        if eval_rows.empty:
            continue

        X_eval = eval_rows[feature_cols]
        
        d_lower = d_models['lower'].predict(X_eval)
        d_pred = d_models['point'].predict(X_eval)
        d_upper = d_models['upper'].predict(X_eval)
        d_lower = np.minimum(d_lower, d_pred)
        d_upper = np.maximum(d_upper, d_pred)

        s_lower = s_models['lower'].predict(X_eval)
        s_pred = s_models['point'].predict(X_eval)
        s_upper = s_models['upper'].predict(X_eval)
        s_lower = np.minimum(s_lower, s_pred)
        s_upper = np.maximum(s_upper, s_pred)

        d_mae, d_rmse = mae_rmse(eval_rows[d_target], d_pred)
        s_mae, s_rmse = mae_rmse(eval_rows[s_target], s_pred)
        d_wape = wape(eval_rows[d_target], d_pred)
        s_wape = wape(eval_rows[s_target], s_pred)
        summary_by_h.append({
            'horizon': h, 'demand_mae': d_mae, 'demand_rmse': d_rmse, 'demand_wape_pct': d_wape,
            'supply_mae': s_mae, 'supply_rmse': s_rmse, 'supply_wape_pct': s_wape,
            'n_rows': len(eval_rows),
        })

        detail_chunks.append(pd.DataFrame({
            'Region': eval_rows['Region'].values, 'Brand': eval_rows['Brand'].values,
            'Country': eval_rows['Country'].values, 'MRP': eval_rows['MRP'].values,
            'Product Group': eval_rows['Product Group'].values,
            'horizon': h,
            'target_week': eval_rows['week_start'].values,
            'actual_demand': eval_rows[d_target].values, 
            'predicted_demand': d_pred, 'predicted_demand_lower': d_lower, 'predicted_demand_upper': d_upper,
            'actual_supply': eval_rows[s_target].values, 
            'predicted_supply': s_pred, 'predicted_supply_lower': s_lower, 'predicted_supply_upper': s_upper,
        }))
        print(f'  horizon {h}: demand WAPE {d_wape:.1f}% | supply WAPE {s_wape:.1f}% '
              f'({len(eval_rows)} eval rows)')

    detail_df = pd.concat(detail_chunks, ignore_index=True) if detail_chunks else pd.DataFrame()
    summary_df = pd.DataFrame(summary_by_h)
    detail_df.to_csv('lgbm_backtest_details.csv', index=False)
    summary_df.to_csv('lgbm_backtest_summary.csv', index=False)

    overall_d_wape = wape(detail_df['actual_demand'], detail_df['predicted_demand'])
    overall_s_wape = wape(detail_df['actual_supply'], detail_df['predicted_supply'])
    overall_d_mae, overall_d_rmse = mae_rmse(detail_df['actual_demand'], detail_df['predicted_demand'])
    overall_s_mae, overall_s_rmse = mae_rmse(detail_df['actual_supply'], detail_df['predicted_supply'])

    print('\n=== LightGBM overall accuracy across all series/horizons (held-out weeks) ===')
    print(f'Demand   -> MAE: {overall_d_mae:.2f} | RMSE: {overall_d_rmse:.2f} | WAPE: {overall_d_wape:.1f}%')
    print(f'Supply   -> MAE: {overall_s_mae:.2f} | RMSE: {overall_s_rmse:.2f} | WAPE: {overall_s_wape:.1f}%')
    print('Saved lgbm_backtest_details.csv and lgbm_backtest_summary.csv')


def classify_band(doh_pred, safety_vals):
    """DOH vs Safety Stock Days -> stockout / understock / healthy / overstock."""
    lo, mid, hi = BAND_CONDITIONS_RATIOS
    conditions = [
        doh_pred < lo * safety_vals,
        (doh_pred >= lo * safety_vals) & (doh_pred < mid * safety_vals),
        (doh_pred >= mid * safety_vals) & (doh_pred <= hi * safety_vals),
        doh_pred > hi * safety_vals,
    ]
    choices = ['stockout_risk', 'understock', 'healthy', 'overstock']
    return np.select(conditions, choices, default='unknown')


def compute_diagnostic_features(feat_df, latest, all_weeks, last_week,
                                 chronic_window=8, chronic_frac=0.75,
                                 breadth_z_threshold=2.5, breadth_threshold=0.3):
    """
    Compute the CURRENT-WEEK signals needed for root-cause diagnosis in
    summarize_risk.py. These describe already-known conditions, not
    predictions, so they're computed once per series and reused across
    every forecast horizon for that series.
    """
    grouped = feat_df.groupby(KEY, sort=False)

    # --- week-over-week lag-1 for fields we need trend direction on ---
    lag_targets = ['Unconfirmed Orders', 'In-transit Orders']
    lag_df = feat_df[KEY + ['week_start']].copy()
    for c in lag_targets:
        lag_df[f'{c}_lag1_diag'] = grouped[c].shift(1)

    # --- trailing 8-week average Total Supply as a "planned/expected
    # supply" proxy -- the data has no explicit supply-plan column, so
    # what a series' supply normally looks like stands in for the plan ---
    lag_df['Total Supply_rollmean8_diag'] = grouped['Total Supply'].transform(
        lambda s: s.shift(1).rolling(8).mean()
    )

    # --- rolling baseline for Unconfirmed Orders, so po_conversion_failure
    # can test "large for THIS product" -- comparing against Confirmed
    # Orders was a scale mismatch (Confirmed runs ~10x higher than
    # Unconfirmed in this data by construction, so that test never fired) ---
    lag_df['Unconfirmed Orders_rollmean8_diag'] = grouped['Unconfirmed Orders'].transform(
        lambda s: s.shift(1).rolling(8).mean()
    )

    # --- rolling baseline for Packed + Ready-for-ship combined, so the
    # pipeline_bottleneck rule can test "large relative to this series'
    # own normal level" instead of just "nonzero" (which fired on almost
    # any backlog and over-triggered) ---
    packed_ready = feat_df['Packed Orders'] + feat_df['Ready for ship Orders']
    lag_df['PackedReady_rollmean8_diag'] = packed_ready.groupby(
        [feat_df[k] for k in KEY]
    ).transform(lambda s: s.shift(1).rolling(8).mean())

    diag_latest = lag_df[lag_df['week_start'] == last_week].drop(columns=['week_start'])
    diag = latest.merge(diag_latest, on=KEY, how='left')

    # --- current (horizon-0) Days On Hand, from ACTUAL current-week
    # Inventory/Demand -- not predicted. Used downstream by
    # generate_alerts.py to interpolate a fractional weeks_until_breach
    # between "now" and the first forecasted breach horizon. ---
    diag['current_days_on_hand'] = np.where(
        diag['Demand For Week'] > 0,
        diag['Inventory'] / (diag['Demand For Week'] / 7.0),
        np.nan,
    )

    # --- chronic undersupply: Inventory Movement negative in most of the
    # last `chronic_window` known weeks -- a persistent drain rather than
    # a single-week trigger ---
    recent_weeks = set(all_weeks[-chronic_window:])
    recent = feat_df[feat_df['week_start'].isin(recent_weeks)]
    if 'Inventory Movement' in recent.columns:
        neg_frac = (
            recent.assign(_neg=recent['Inventory Movement'] < 0)
            .groupby(KEY, sort=False)['_neg'].mean()
            .reset_index()
            .rename(columns={'_neg': 'chronic_undersupply_frac'})
        )
        diag = diag.merge(neg_frac, on=KEY, how='left')
    else:
        diag['chronic_undersupply_frac'] = np.nan
    diag['chronic_undersupply_flag'] = diag['chronic_undersupply_frac'].fillna(0) >= chronic_frac

    # --- demand Z-score: this week's actual demand vs its own recent
    # baseline (rolling mean/std features already built by
    # build_features.py), in std-dev units ---
    baseline = diag['Demand For Week_rollmean8']
    sigma = diag['Demand For Week_rollstd8']
    with np.errstate(divide='ignore', invalid='ignore'):
        z = (diag['Demand For Week'] - baseline) / sigma
    diag['demand_z'] = z.replace([np.inf, -np.inf], np.nan)
    diag['demand_z_flag'] = diag['demand_z'].abs() > breadth_z_threshold

    # --- region-wide breadth check: what fraction of series in each
    # Region are showing an abnormal demand Z this week? If it's above
    # the breadth threshold, an individual series' spike is more likely
    # a systemic/regional shock than a SKU-specific one. ---
    region_frac = diag['demand_z_flag'].groupby(diag['Region']).transform('mean')
    diag['region_breadth_frac'] = region_frac
    diag['region_shock_flag'] = region_frac > breadth_threshold

    return diag


def real_forecast(feat_df, max_horizon, breadth_threshold=0.3):
    """Train on ALL available data and forecast the real future horizon."""
    all_weeks = sorted(feat_df['week_start'].unique())
    last_week = all_weeks[-1]
    feature_cols = get_feature_cols(feat_df)

    # "current" feature row per series = the most recent week's features
    latest = feat_df[feat_df['week_start'] == last_week].copy()

    diag = compute_diagnostic_features(
        feat_df, latest, all_weeks, last_week, breadth_threshold=breadth_threshold
    )

    diag_cols = [
        'Unconfirmed Orders', 'Confirmed Orders', 'Packed Orders',
        'Ready for ship Orders', 'In-transit Orders', 'Purchase Requisition',
        'Total Supply', 'Demand For Week', 'Demand For Week_rollmean8',
        'Demand For Week_rollstd8',
        'Unconfirmed Orders_lag1_diag', 'In-transit Orders_lag1_diag',
        'Unconfirmed Orders_rollmean8_diag',
        'Total Supply_rollmean8_diag', 'PackedReady_rollmean8_diag',
        'demand_z', 'demand_z_flag', 'region_breadth_frac', 'region_shock_flag',
        'chronic_undersupply_flag', 'current_days_on_hand',
    ]

    import os
    import pickle
    os.makedirs('models', exist_ok=True)

    results = []
    for h in range(1, max_horizon + 1):
        d_target = f'target_demand_h{h}'
        s_target = f'target_supply_h{h}'
        d_models = train_one_horizon(feat_df, feature_cols, d_target)
        s_models = train_one_horizon(feat_df, feature_cols, s_target)

        # Save models for fast single-series inference later
        with open(f'models/demand_h{h}.pkl', 'wb') as f:
            pickle.dump(d_models, f)
        with open(f'models/supply_h{h}.pkl', 'wb') as f:
            pickle.dump(s_models, f)

        X_latest = latest[feature_cols]
        d_lower = d_models['lower'].predict(X_latest)
        d_pred = d_models['point'].predict(X_latest)
        d_upper = d_models['upper'].predict(X_latest)
        d_lower = np.clip(np.minimum(d_lower, d_pred), 0.01, None)
        d_pred = np.clip(d_pred, 0.01, None)
        d_upper = np.clip(np.maximum(d_upper, d_pred), 0.01, None)

        s_lower = s_models['lower'].predict(X_latest)
        s_pred = s_models['point'].predict(X_latest)
        s_upper = s_models['upper'].predict(X_latest)
        s_lower = np.minimum(s_lower, s_pred)
        s_upper = np.maximum(s_upper, s_pred)

        future_week = last_week + pd.Timedelta(weeks=h)
        chunk = pd.DataFrame({
            'Region': diag['Region'].values, 'Brand': diag['Brand'].values,
            'Country': diag['Country'].values, 'MRP': diag['MRP'].values,
            'Product Group': diag['Product Group'].values,
            'week_start': future_week,
            'horizon': h,
            'forecast_demand': d_pred,
            'forecast_demand_lower': d_lower,
            'forecast_demand_upper': d_upper,
            'forecast_supply': s_pred,
            'forecast_supply_lower': s_lower,
            'forecast_supply_upper': s_upper,
            'assumed_safety_stock_days': latest['Safety Stock Days'].values,
        })
        for c in diag_cols:
            chunk[c] = diag[c].values
        results.append(chunk)
        print(f'  horizon {h} ({future_week.date()}): forecasted {len(latest)} series')

    out = pd.concat(results, ignore_index=True)
    out.to_csv('lgbm_forecast_results.csv', index=False)
    out.to_parquet('lgbm_forecast_results.parquet', index=False)
    print(f'Saved lgbm_forecast_results.csv ({len(out)} rows)')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', type=str, default='features.parquet')
    parser.add_argument('--max_horizon', type=int, default=8)
    parser.add_argument('--test_frac', type=float, default=0.2)
    parser.add_argument('--forecast', action='store_true',
                         help='Also train on all data and produce the real future forecast')
    parser.add_argument('--skip_backtest', action='store_true',
                         help='Skip the backtest step (useful if you already ran it and just want --forecast)')
    parser.add_argument('--breadth_threshold', type=float, default=0.3,
                         help='Fraction of series in a Region with |demand Z| > 2.5 needed to '
                              'flag a region-wide external_demand_shock (default 0.3 = 30%%).')
    args = parser.parse_args()

    feat_df = pd.read_parquet(args.input)
    for c in CAT_COLS:
        feat_df[c] = feat_df[c].astype('category')

    if not args.skip_backtest:
        print('--- Backtesting LightGBM (train on first ~80% of weeks, test on last ~20%) ---')
        backtest(feat_df, args.max_horizon, args.test_frac)

    if args.forecast:
        print('\n--- Training on ALL data and forecasting real future weeks ---')
        real_forecast(feat_df, args.max_horizon, breadth_threshold=args.breadth_threshold)


if __name__ == '__main__':
    main()