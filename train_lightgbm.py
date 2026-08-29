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
    lgbm_forecast_results.csv -- same shape as forecast_pipeline.py's
    forecast_results.csv, so summarize_risk.py works on it unchanged
    (point it at this file with --input).
"""
import argparse
import numpy as np
import pandas as pd
import lightgbm as lgb

KEY = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']
CAT_COLS = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']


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
)


def train_one_horizon(train_df, feature_cols, target_col):
    train_rows = train_df.dropna(subset=[target_col])
    X = train_rows[feature_cols]
    y = train_rows[target_col]
    model = lgb.LGBMRegressor(**LGBM_PARAMS)
    model.fit(X, y, categorical_feature=CAT_COLS)
    return model


def backtest(feat_df, max_horizon, test_frac):
    n_weeks = feat_df['week_start'].nunique()
    all_weeks = sorted(feat_df['week_start'].unique())
    test_n = max(1, round(n_weeks * test_frac))
    train_anchor_weeks = all_weeks[: n_weeks - test_n]
    last_train_week = train_anchor_weeks[-1]

    print(f'Total weeks: {n_weeks} | Held-out test weeks: {test_n} | '
          f'Last training-anchor week: {last_train_week.date()}')

    feature_cols = get_feature_cols(feat_df)
    train_df = feat_df[feat_df['week_start'] <= last_train_week]

    detail_rows = []
    summary_by_h = []

    for h in range(1, max_horizon + 1):
        d_target = f'target_demand_h{h}'
        i_target = f'target_inventory_h{h}'

        d_model = train_one_horizon(train_df, feature_cols, d_target)
        i_model = train_one_horizon(train_df, feature_cols, i_target)

        # rows whose target (h weeks ahead) lands within the held-out window
        eval_rows = train_df.dropna(subset=[d_target, i_target]).copy()
        target_week_index = eval_rows['week_start'].map(lambda w: all_weeks.index(w) + h)
        in_test = target_week_index >= (n_weeks - test_n)
        eval_rows = eval_rows[in_test]
        if eval_rows.empty:
            continue

        X_eval = eval_rows[feature_cols]
        d_pred = d_model.predict(X_eval)
        i_pred = i_model.predict(X_eval)

        d_mae, d_rmse = mae_rmse(eval_rows[d_target], d_pred)
        i_mae, i_rmse = mae_rmse(eval_rows[i_target], i_pred)
        d_wape = wape(eval_rows[d_target], d_pred)
        i_wape = wape(eval_rows[i_target], i_pred)
        summary_by_h.append({
            'horizon': h, 'demand_mae': d_mae, 'demand_rmse': d_rmse, 'demand_wape_pct': d_wape,
            'inventory_mae': i_mae, 'inventory_rmse': i_rmse, 'inventory_wape_pct': i_wape,
            'n_rows': len(eval_rows),
        })

        for idx, row in eval_rows.reset_index(drop=True).iterrows():
            detail_rows.append({
                'Region': row['Region'], 'Brand': row['Brand'], 'Country': row['Country'],
                'MRP': row['MRP'], 'Product Group': row['Product Group'],
                'horizon': h,
                'target_week': row['week_start'],
                'actual_demand': row[d_target], 'predicted_demand': d_pred[idx],
                'actual_inventory': row[i_target], 'predicted_inventory': i_pred[idx],
            })
        print(f'  horizon {h}: demand WAPE {d_wape:.1f}% | inventory WAPE {i_wape:.1f}% '
              f'({len(eval_rows)} eval rows)')

    detail_df = pd.DataFrame(detail_rows)
    summary_df = pd.DataFrame(summary_by_h)
    detail_df.to_csv('lgbm_backtest_details.csv', index=False)
    summary_df.to_csv('lgbm_backtest_summary.csv', index=False)

    overall_d_wape = wape(detail_df['actual_demand'], detail_df['predicted_demand'])
    overall_i_wape = wape(detail_df['actual_inventory'], detail_df['predicted_inventory'])
    overall_d_mae, overall_d_rmse = mae_rmse(detail_df['actual_demand'], detail_df['predicted_demand'])
    overall_i_mae, overall_i_rmse = mae_rmse(detail_df['actual_inventory'], detail_df['predicted_inventory'])

    print('\n=== LightGBM overall accuracy across all series/horizons (held-out weeks) ===')
    print(f'Demand   -> MAE: {overall_d_mae:.2f} | RMSE: {overall_d_rmse:.2f} | WAPE: {overall_d_wape:.1f}%')
    print(f'Inventory-> MAE: {overall_i_mae:.2f} | RMSE: {overall_i_rmse:.2f} | WAPE: {overall_i_wape:.1f}%')
    print('Saved lgbm_backtest_details.csv and lgbm_backtest_summary.csv')


def real_forecast(feat_df, max_horizon):
    """Train on ALL available data and forecast the real future horizon."""
    all_weeks = sorted(feat_df['week_start'].unique())
    last_week = all_weeks[-1]
    feature_cols = get_feature_cols(feat_df)

    # "current" feature row per series = the most recent week's features
    latest = feat_df[feat_df['week_start'] == last_week].copy()

    results = []
    for h in range(1, max_horizon + 1):
        d_target = f'target_demand_h{h}'
        i_target = f'target_inventory_h{h}'
        d_model = train_one_horizon(feat_df, feature_cols, d_target)
        i_model = train_one_horizon(feat_df, feature_cols, i_target)

        X_latest = latest[feature_cols]
        d_pred = d_model.predict(X_latest)
        i_pred = i_model.predict(X_latest)
        d_pred = np.clip(d_pred, 0.01, None)

        doh_pred = i_pred / (d_pred / 7.0)
        safety = latest['Safety Stock Days']
        stockout = (doh_pred < safety.values).astype(int)

        future_week = last_week + pd.Timedelta(weeks=h)
        for idx, (_, row) in enumerate(latest.iterrows()):
            results.append({
                'Region': row['Region'], 'Brand': row['Brand'], 'Country': row['Country'],
                'MRP': row['MRP'], 'Product Group': row['Product Group'],
                'week_start': future_week,
                'forecast_demand': d_pred[idx],
                'forecast_inventory': i_pred[idx],
                'forecast_days_on_hand': doh_pred[idx],
                'assumed_safety_stock_days': row['Safety Stock Days'],
                'predicted_stockout_risk': stockout[idx],
            })
        print(f'  horizon {h} ({future_week.date()}): forecasted {len(latest)} series')

    out = pd.DataFrame(results)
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
    args = parser.parse_args()

    feat_df = pd.read_parquet(args.input)
    for c in CAT_COLS:
        feat_df[c] = feat_df[c].astype('category')

    if not args.skip_backtest:
        print('--- Backtesting LightGBM (train on first ~80% of weeks, test on last ~20%) ---')
        backtest(feat_df, args.max_horizon, args.test_frac)

    if args.forecast:
        print('\n--- Training on ALL data and forecasting real future weeks ---')
        real_forecast(feat_df, args.max_horizon)


if __name__ == '__main__':
    main()
