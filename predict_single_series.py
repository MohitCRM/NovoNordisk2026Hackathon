import argparse
import pandas as pd
import numpy as np
import pickle
import json
import os
import importlib.util

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--region', type=str, required=True)
    parser.add_argument('--brand', type=str, required=True)
    parser.add_argument('--country', type=str, required=True)
    parser.add_argument('--mrp', type=str, required=True)
    parser.add_argument('--product_group', type=str, required=True)
    parser.add_argument('--max_horizon', type=int, default=12)
    args = parser.parse_args()

    # Load train module to reuse functions
    spec = importlib.util.spec_from_file_location("tl", "train_lightgbm-2.py")
    tl = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tl)

    feat_df = pd.read_parquet('features.parquet')
    for c in tl.CAT_COLS:
        feat_df[c] = feat_df[c].astype('category')

    # Filter to single series
    series_mask = (
        (feat_df['Region'] == args.region) &
        (feat_df['Brand'] == args.brand) &
        (feat_df['Country'] == args.country) &
        (feat_df['MRP'] == args.mrp) &
        (feat_df['Product Group'] == args.product_group)
    )
    series_feat_df = feat_df[series_mask].copy()

    if series_feat_df.empty:
        print(json.dumps({"success": False, "message": "Series not found in features.parquet"}))
        return

    all_weeks = sorted(feat_df['week_start'].unique())
    last_week = all_weeks[-1]
    
    # We pass the full feat_df for diagnostic computations because things like
    # 'region_breadth_frac' depend on the whole dataset.
    # Wait, compute_diagnostic_features takes feat_df and latest.
    latest_all = feat_df[feat_df['week_start'] == last_week].copy()
    
    diag_all = tl.compute_diagnostic_features(feat_df, latest_all, all_weeks, last_week)
    
    # Now filter diag to just our series
    diag_mask = (
        (diag_all['Region'] == args.region) &
        (diag_all['Brand'] == args.brand) &
        (diag_all['Country'] == args.country) &
        (diag_all['MRP'] == args.mrp) &
        (diag_all['Product Group'] == args.product_group)
    )
    diag = diag_all[diag_mask].copy()
    latest_mask = (
        (latest_all['Region'] == args.region) &
        (latest_all['Brand'] == args.brand) &
        (latest_all['Country'] == args.country) &
        (latest_all['MRP'] == args.mrp) &
        (latest_all['Product Group'] == args.product_group)
    )
    latest = latest_all[latest_mask].copy()

    feature_cols = tl.get_feature_cols(feat_df)
    X_latest = latest[feature_cols]

    results = []
    
    current_inventory = latest['Inventory'].values[0]
    safety_stock = latest['Safety Stock Days'].values[0]

    # Tracking cumulative sums for DOH calculation
    cum_supply = {'point': 0, 'lower': 0, 'upper': 0}
    cum_demand = {'point': 0, 'lower': 0, 'upper': 0}

    for h in range(1, args.max_horizon + 1):
        if not os.path.exists(f'models/demand_h{h}.pkl'):
            print(json.dumps({"success": False, "message": f"Model for horizon {h} not found. Train global model first."}))
            return
            
        with open(f'models/demand_h{h}.pkl', 'rb') as f:
            d_models = pickle.load(f)
        with open(f'models/supply_h{h}.pkl', 'rb') as f:
            s_models = pickle.load(f)

        d_lower = d_models['lower'].predict(X_latest)[0]
        d_pred = d_models['point'].predict(X_latest)[0]
        d_upper = d_models['upper'].predict(X_latest)[0]
        d_lower = float(np.clip(np.minimum(d_lower, d_pred), 0.01, None))
        d_pred = float(np.clip(d_pred, 0.01, None))
        d_upper = float(np.clip(np.maximum(d_upper, d_pred), 0.01, None))

        s_lower = s_models['lower'].predict(X_latest)[0]
        s_pred = s_models['point'].predict(X_latest)[0]
        s_upper = s_models['upper'].predict(X_latest)[0]
        s_lower = float(np.minimum(s_lower, s_pred))
        s_pred = float(s_pred)
        s_upper = float(np.maximum(s_upper, s_pred))
        
        cum_supply['point'] += s_pred
        cum_demand['point'] += d_pred
        cum_supply['lower'] += s_lower
        cum_demand['upper'] += d_upper
        cum_supply['upper'] += s_upper
        cum_demand['lower'] += d_lower

        inv_point = max(0, current_inventory + cum_supply['point'] - cum_demand['point'])
        inv_lower = max(0, current_inventory + cum_supply['lower'] - cum_demand['upper'])
        inv_upper = max(0, current_inventory + cum_supply['upper'] - cum_demand['lower'])

        doh_point = inv_point / (d_pred / 7.0) if d_pred > 0 else 0
        doh_lower = inv_lower / (d_upper / 7.0) if d_upper > 0 else 0
        doh_upper = inv_upper / (d_lower / 7.0) if d_lower > 0 else 0
        
        # band classifications
        def classify(doh_val):
            lo, mid, hi = 0.8, 1.0, 3.0
            if doh_val < lo * safety_stock: return 'stockout_risk'
            if doh_val < mid * safety_stock: return 'understock'
            if doh_val <= hi * safety_stock: return 'healthy'
            return 'overstock'

        future_week = pd.to_datetime(last_week) + pd.Timedelta(weeks=h)
        
        results.append({
            "week": future_week.strftime('%Y-%m-%d'),
            "demand": {"point": d_pred, "lower": d_lower, "upper": d_upper},
            "supply": {"point": s_pred, "lower": s_lower, "upper": s_upper},
            "doh": {
                "doh_point": doh_point, "doh_lower": doh_lower, "doh_upper": doh_upper,
                "band_point": classify(doh_point),
                "band_lower": classify(doh_lower),
                "band_upper": classify(doh_upper)
            }
        })

    print(json.dumps({
        "success": True,
        "generated_at_week": str(pd.to_datetime(last_week).strftime('%Y-%m-%d')),
        "horizon_weeks": args.max_horizon,
        "forecasts": results
    }))

if __name__ == '__main__':
    main()
