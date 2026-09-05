import os
import pandas as pd
from pymongo import MongoClient
from dotenv import load_dotenv
import certifi

def main():
    load_dotenv("backend/.env")
    uri = os.getenv("DB_CONNECT_STRING")
    if not uri:
        raise ValueError("DB_CONNECT_STRING not found in backend/.env")
        
    print("Connecting to MongoDB...")
    client = MongoClient(uri, tlsCAFile=certifi.where())
    db = client.get_default_database()
    
    print("Fetching Series...")
    series_cursor = db.series.find({})
    series_list = list(series_cursor)
    series_df = pd.DataFrame(series_list)
    
    print("Fetching WeeklyActuals...")
    actuals_cursor = db.weeklyactuals.find({})
    actuals_list = list(actuals_cursor)
    actuals_df = pd.DataFrame(actuals_list)
    
    print("Merging data...")
    series_df = series_df.rename(columns={
        '_id': 'series_id_mongo',
        'region': 'Region',
        'brand': 'Brand',
        'country': 'Country',
        'mrp_method': 'MRP',
        'product_group': 'Product Group',
        'safety_stock_days': 'Safety Stock Days'
    })
    
    actuals_df = actuals_df.rename(columns={
        'series_id': 'series_id_mongo',
        'week_start': 'week_start',
        'inventory': 'Inventory',
        'demand_for_week': 'Demand For Week',
        'inventory_movement': 'Inventory Movement',
        'total_supply': 'Total Supply',
        'confirmed_orders': 'Confirmed Orders',
        'packed_orders': 'Packed Orders',
        'ready_for_ship_orders': 'Ready for ship Orders',
        'in_transit_orders': 'In-transit Orders',
        'unconfirmed_orders': 'Unconfirmed Orders',
        'purchase_requisition': 'Purchase Requisition',
    })
    
    df = actuals_df.merge(series_df[['series_id_mongo', 'Region', 'Brand', 'Country', 'MRP', 'Product Group', 'Safety Stock Days']], on='series_id_mongo', how='left')
    
    df = df.drop(columns=['series_id_mongo', '_id', 'expected_stock_out', 'createdAt', 'updatedAt', '__v'], errors='ignore')
    
    df['week_start'] = pd.to_datetime(df['week_start']).dt.strftime('%Y-%m-%d')
    
    df.to_parquet('long_format.parquet', index=False)
    print(f"Exported {len(df)} rows to long_format.parquet")

if __name__ == '__main__':
    main()
