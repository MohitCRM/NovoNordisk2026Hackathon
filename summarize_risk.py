"""
Step 3 (optional): Turn forecast_results.csv into a hackathon-ready
"Corridor Alert" summary:
  - one row per series with the EARLIEST predicted stockout week (if any)
  - risk counts by Region / Brand
  - a top-N highest-risk list (soonest predicted stockout first)

Usage:
    python summarize_risk.py
    python summarize_risk.py --top 50

Output:
    risk_summary.csv       (one row per series)
    top_risk_list.csv      (top-N soonest-to-stockout series)
"""
import argparse
import pandas as pd


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--top', type=int, default=50)
    parser.add_argument('--input', type=str, default='forecast_results.csv')
    args = parser.parse_args()

    df = pd.read_csv(args.input, parse_dates=['week_start'])
    key = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']

    risky = df[df['predicted_stockout_risk'] == 1].sort_values('week_start')
    first_risk = risky.groupby(key, as_index=False).first()
    first_risk = first_risk.rename(columns={'week_start': 'first_predicted_stockout_week'})

    all_series = df[key].drop_duplicates()
    summary = all_series.merge(first_risk, on=key, how='left')
    summary['at_risk_in_horizon'] = summary['first_predicted_stockout_week'].notna()
    summary = summary.sort_values('first_predicted_stockout_week')

    summary.to_csv('risk_summary.csv', index=False)
    print(f'Wrote risk_summary.csv ({len(summary)} series)')
    print(f"  At-risk series in forecast horizon: {summary['at_risk_in_horizon'].sum()} "
          f"of {len(summary)} ({summary['at_risk_in_horizon'].mean():.1%})")

    top = summary[summary['at_risk_in_horizon']].head(args.top)
    top.to_csv('top_risk_list.csv', index=False)
    print(f'Wrote top_risk_list.csv (top {len(top)} soonest-to-stockout series)')

    print('\nBy Region (# series at risk):')
    print(summary.groupby('Region')['at_risk_in_horizon'].sum().sort_values(ascending=False))

    print('\nBy Brand (# series at risk):')
    print(summary.groupby('Brand')['at_risk_in_horizon'].sum().sort_values(ascending=False))


if __name__ == '__main__':
    main()
