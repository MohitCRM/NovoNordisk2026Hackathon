"""
Step 1: Reshape the wide-format "Inventory Corridor Alert" Excel export
into a clean long-format table (one row per series per week).

Usage:
    python reshape_data.py path/to/Inventry_Corridor_Alert_Weekly_Aug2026_Jul2027.xlsx

Output:
    long_format.parquet  (and long_format.csv)

Expected input layout (as produced by the export tool):
  - Sheet name: "Export"
  - Row 1: Year, Row 2: Month, Row 3: Week (ISO week number) -- these only
    have a value at the start of each weekly block of columns.
  - Row 4: column headers, repeating every 13 columns:
      Inventory, Demand For Week, Inventory Movement, Total Supply,
      Confirmed Orders, Packed Orders, Ready for ship Orders,
      In-transit Orders, Unconfirmed Orders, Purchase Requisition,
      Days On Hands (in days), Safety Stock Days, Expected Stock Out
  - Columns A-E (first 5) are id columns: Region, Brand, Country, MRP,
    Product Group.
  - Data starts row 5.

If your file has a different sheet name or column layout, adjust the
constants below.
"""
import sys
import datetime
import openpyxl
import pandas as pd

SHEET_NAME = 'Export'
ID_COLS = ['Region', 'Brand', 'Country', 'MRP', 'Product Group']
METRICS_PER_BLOCK = 13
METRIC_NAMES = [
    'Inventory', 'Demand For Week', 'Inventory Movement', 'Total Supply',
    'Confirmed Orders', 'Packed Orders', 'Ready for ship Orders',
    'In-transit Orders', 'Unconfirmed Orders', 'Purchase Requisition',
    'Days On Hands (in days)', 'Safety Stock Days', 'Expected Stock Out',
]


def iso_to_monday(year, week):
    return datetime.date.fromisocalendar(int(year), int(week), 1)


def find_week_blocks(ws):
    """Return list of (start_col_idx, year, month, week) for each weekly block."""
    year_row = [c.value for c in ws[1]]
    month_row = [c.value for c in ws[2]]
    week_row = [c.value for c in ws[3]]

    block_starts = [i for i, v in enumerate(week_row) if isinstance(v, (int, float))]

    blocks = []
    last_year, last_month = None, None
    for start in block_starts:
        y = year_row[start] if year_row[start] is not None else last_year
        mo = month_row[start] if month_row[start] is not None else last_month
        last_year, last_month = y, mo
        wk = week_row[start]
        blocks.append((start, y, wk))
    return blocks


def main():
    if len(sys.argv) < 2:
        print('Usage: python reshape_data.py <path_to_xlsx>')
        sys.exit(1)

    xlsx_path = sys.argv[1]
    print(f'Loading {xlsx_path} ...')
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)
    ws = wb[SHEET_NAME]

    blocks = find_week_blocks(ws)
    print(f'Found {len(blocks)} weekly blocks.')

    records = []
    row_count = 0
    for row in ws.iter_rows(min_row=5, values_only=True):
        if row[0] is None:
            continue
        key = row[0:5]
        for start, y, wk in blocks:
            vals = row[start:start + METRICS_PER_BLOCK]
            week_date = iso_to_monday(y, wk)
            records.append(list(key) + [week_date] + list(vals))
        row_count += 1

    print(f'Processed {row_count} series.')

    cols = ID_COLS + ['week_start'] + METRIC_NAMES
    df = pd.DataFrame.from_records(records, columns=cols)
    df['week_start'] = pd.to_datetime(df['week_start'])
    for c in METRIC_NAMES:
        df[c] = pd.to_numeric(df[c], errors='coerce')

    print(f'Long-format shape: {df.shape}')
    df.to_parquet('long_format.parquet', index=False)
    df.to_csv('long_format.csv', index=False)
    print('Saved long_format.parquet and long_format.csv')


if __name__ == '__main__':
    main()
