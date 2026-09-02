import pandas as pd
import numpy as np

def main():
    print("Loading forecast results...")
    df = pd.read_csv('lgbm_forecast_results.csv')
    df['week_start'] = pd.to_datetime(df['week_start'])
    
    print("Loading features to get current inventory...")
    feat_df = pd.read_parquet('features.parquet')
    feat_df['week_start'] = pd.to_datetime(feat_df['week_start'])
    last_week = feat_df['week_start'].max()
    latest_inventory = feat_df[feat_df['week_start'] == last_week][['Region', 'Brand', 'Country', 'MRP', 'Product Group', 'Inventory']]
    latest_inventory.rename(columns={'Inventory': 'current_inventory'}, inplace=True)
    
    # Merge current inventory
    df = df.merge(latest_inventory, on=['Region', 'Brand', 'Country', 'MRP', 'Product Group'], how='left')
    
    # Sort by series and horizon to calculate cumulative sums correctly
    df = df.sort_values(['Region', 'Brand', 'Country', 'MRP', 'Product Group', 'horizon']).reset_index(drop=True)
    
    grouped = df.groupby(['Region', 'Brand', 'Country', 'MRP', 'Product Group'], sort=False)
    
    # Calculate cumulative supply and demand for lower, point, and upper bounds
    print("Calculating cumulative inventory...")
    
    # Point Inventory
    cum_supply_point = grouped['forecast_supply'].cumsum()
    cum_demand_point = grouped['forecast_demand'].cumsum()
    df['forecast_inventory'] = df['current_inventory'] + cum_supply_point - cum_demand_point
    df['forecast_inventory'] = df['forecast_inventory'].clip(lower=0)
    
    # Lower Inventory (worst case = least supply, most demand)
    cum_supply_lower = grouped['forecast_supply_lower'].cumsum()
    cum_demand_upper = grouped['forecast_demand_upper'].cumsum()
    df['forecast_inventory_lower'] = df['current_inventory'] + cum_supply_lower - cum_demand_upper
    df['forecast_inventory_lower'] = df['forecast_inventory_lower'].clip(lower=0)
    
    # Upper Inventory (best case = most supply, least demand)
    cum_supply_upper = grouped['forecast_supply_upper'].cumsum()
    cum_demand_lower = grouped['forecast_demand_lower'].cumsum()
    df['forecast_inventory_upper'] = df['current_inventory'] + cum_supply_upper - cum_demand_lower
    df['forecast_inventory_upper'] = df['forecast_inventory_upper'].clip(lower=0)
    
    # Calculate DOH
    print("Calculating DOH bounds...")
    
    # DOH Point
    df['forecast_days_on_hand'] = np.where(df['forecast_demand'] > 0, df['forecast_inventory'] / (df['forecast_demand'] / 7.0), np.nan)
    
    # DOH Lower (worst case = inventory lower / demand upper)
    df['forecast_doh_lower'] = np.where(df['forecast_demand_upper'] > 0, df['forecast_inventory_lower'] / (df['forecast_demand_upper'] / 7.0), np.nan)
    
    # DOH Upper (best case = inventory upper / demand lower)
    df['forecast_doh_upper'] = np.where(df['forecast_demand_lower'] > 0, df['forecast_inventory_upper'] / (df['forecast_demand_lower'] / 7.0), np.nan)
    
    # Re-calculate band based on point DOH
    # thresholds for the DOH-vs-safety-stock band
    BAND_CONDITIONS_RATIOS = (0.8, 1.0, 3.0)
    lo, mid, hi = BAND_CONDITIONS_RATIOS
    safety_vals = df['assumed_safety_stock_days']
    
    def classify_bands(doh_series):
        conditions = [
            doh_series < lo * safety_vals,
            (doh_series >= lo * safety_vals) & (doh_series < mid * safety_vals),
            (doh_series >= mid * safety_vals) & (doh_series <= hi * safety_vals),
            doh_series > hi * safety_vals,
        ]
        choices = ['stockout_risk', 'understock', 'healthy', 'overstock']
        return np.select(conditions, choices, default='unknown')
    
    df['band_point'] = classify_bands(df['forecast_days_on_hand'])
    df['band_lower'] = classify_bands(df['forecast_doh_lower'])
    df['band_upper'] = classify_bands(df['forecast_doh_upper'])
    
    df.to_csv('lgbm_forecast_with_inventory.csv', index=False)
    print("Saved lgbm_forecast_with_inventory.csv")

if __name__ == '__main__':
    main()
