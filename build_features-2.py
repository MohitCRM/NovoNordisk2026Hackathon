"""
Step 3a (LightGBM path): build lag/rolling features and multi-horizon
targets for every series, ready for a global LightGBM model.

Why "global"? Instead of training one model per series (like Prophet,
5,000 separate fits), LightGBM trains a handful of models that learn
patterns across ALL series at once -- Region/Brand/Country/Product
Group become categorical features the model can use directly, and it
can also see Total Supply / Purchase Requisition / Confirmed Orders as
real input signals (something Prophet never had access to).

Usage:
    python build_features.py
    python build_features.py --input long_format.parquet --max_horizon 8

Output:
    features.parquet -- one row per (series, week), with:
      - lag features for Demand and Inventory (t-1, t-2, t-3, t-4, t-8)
      - rolling mean/std over the last 4 and 8 weeks
      - the current week's known columns (Safety Stock Days, Total
        Supply, Purchase Requisition, Confirmed Orders, etc.)
      - target_demand_h1..h8 and target_inventory_h1..h8: the actual
        value H weeks ahead (this is what the model learns to predict)
"""
import argparse
import pandas as pd
import numpy as np

KEY = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']
CAT_COLS = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']

FEATURE_SOURCE_COLS = [
    'Inventory', 'Demand For Week', 'Total Supply', 'Confirmed Orders',
    'Packed Orders', 'Ready for ship Orders', 'In-transit Orders',
    'Unconfirmed Orders', 'Purchase Requisition', 'Safety Stock Days',
]

LAGS = [1, 2, 3, 4, 8]
ROLL_WINDOWS = [4, 8]


def build_features(df, max_horizon):
    df = df.sort_values(KEY + ['week_start']).reset_index(drop=True)

    # week-of-year as a mild seasonality signal
    df['week_of_year'] = df['week_start'].dt.isocalendar().week.astype(int)

    grouped = df.groupby(KEY, sort=False)

    # lag features
    for col in ['Demand For Week', 'Inventory']:
        for lag in LAGS:
            df[f'{col}_lag{lag}'] = grouped[col].shift(lag)

        # Shift once per column and reuse for every window/stat combo --
        # the original code called .shift(1) inside each of the 4
        # (window x stat) lambdas separately, i.e. 4 redundant group-by
        # passes per column. Shifting once and re-grouping the shifted
        # series is equivalent but avoids that repeated work.
        shifted = grouped[col].shift(1)
        shifted_grouped = shifted.groupby([df[k] for k in KEY], sort=False)
        for win in ROLL_WINDOWS:
            roll = shifted_grouped.rolling(win)
            df[f'{col}_rollmean{win}'] = roll.mean().reset_index(level=KEY, drop=True)
            df[f'{col}_rollstd{win}'] = roll.std().reset_index(level=KEY, drop=True)

    # current-week known columns as features (these are "known now",
    # not future info -- e.g. Safety Stock Days policy, current supply
    # pipeline state)
    current_feats = [
        'Total Supply', 'Confirmed Orders', 'Packed Orders',
        'Ready for ship Orders', 'In-transit Orders', 'Unconfirmed Orders',
        'Purchase Requisition', 'Safety Stock Days',
    ]
    # (already present under their original names, just keep them)

    # multi-horizon targets: value H weeks ahead, within the same series
    for h in range(1, max_horizon + 1):
        df[f'target_demand_h{h}'] = grouped['Demand For Week'].shift(-h)
        df[f'target_inventory_h{h}'] = grouped['Inventory'].shift(-h)

    return df, current_feats


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', type=str, default='long_format.parquet')
    parser.add_argument('--max_horizon', type=int, default=8)
    parser.add_argument('--output', type=str, default='features.parquet')
    parser.add_argument('--also_csv', action='store_true',
                         help='Also write a .csv copy of the (wide) features file. '
                              'Off by default -- nothing downstream needs it, and it is '
                              'the largest file in the pipeline.')
    args = parser.parse_args()

    df = pd.read_parquet(args.input)
    df['week_start'] = pd.to_datetime(df['week_start'])

    feat_df, current_feats = build_features(df, args.max_horizon)

    for c in CAT_COLS:
        feat_df[c] = feat_df[c].astype('category')

    feat_df.to_parquet(args.output, index=False)
    if args.also_csv:
        csv_output = args.output.rsplit('.', 1)[0] + '.csv'
        feat_df.to_csv(csv_output, index=False)

    lag_cols = [c for c in feat_df.columns if '_lag' in c or '_roll' in c]
    print(f'Built features for {feat_df[KEY].drop_duplicates().shape[0]} series, '
          f'{feat_df.shape[0]} rows.')
    print(f'Lag/rolling feature columns: {len(lag_cols)}')
    print(f'Current-week feature columns: {len(current_feats)}')
    print(f'Categorical columns: {CAT_COLS}')
    if args.also_csv:
        print(f'Saved {args.output} and {args.output.rsplit(".", 1)[0]}.csv')
    else:
        print(f'Saved {args.output}')


if __name__ == '__main__':
    main()
