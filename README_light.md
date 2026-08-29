# Inventory Corridor Alert — Prophet Stockout Forecasting

Predicts future stockout risk per **Region × Country × Product Group**
using Facebook/Meta Prophet, based on your weekly inventory export.

## What this does

Your Excel export has 5,000 product/country series × 52 weeks, and an
empty `Expected Stock Out` column. This pipeline:

1. Reshapes the wide Excel export into a clean long-format table.
2. Fits a Prophet model per series on `Demand For Week` and `Inventory`.
3. Forecasts N weeks beyond your data (default 8).
4. Computes `Days On Hand = Inventory / (Demand/7)` on the forecast,
   and flags a week as **predicted stockout risk** when forecasted
   Days On Hand drops below the series' recent Safety Stock Days —
   the same corridor logic already implicit in your data.
5. Produces a ranked risk summary you can present.

## 1. Setup (one-time)

```bash
# from inside this folder
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Prophet pulls in `cmdstanpy`, which compiles a small Stan model the
first time you import it — that first `import prophet` can take a
minute or two. This is normal, only happens once.

## 2. Reshape your data

```bash
python reshape_data.py "Inventry_Corridor_Alert_Weekly_Aug2026_Jul2027.xlsx"
```

Produces `long_format.parquet` (and a `.csv` copy) — 260,000 rows
(5,000 series × 52 weeks).

If your export has a different sheet name or column order, the
constants at the top of `reshape_data.py` (`SHEET_NAME`, `ID_COLS`,
`METRIC_NAMES`) are the only things you should need to change.

## 3. Run the forecasts

```bash
python forecast_pipeline.py
```

By default this uses **all your CPU cores** in parallel and forecasts
8 weeks ahead. On a decent laptop (4-8 cores) this should take
roughly **3-8 minutes** for all 5,000 series — on a single-core
machine budget closer to 20-25 minutes.

Useful flags:
```bash
python forecast_pipeline.py --horizon 12       # forecast further out
python forecast_pipeline.py --workers 4        # cap parallelism
```

It prints progress every 100 series so you can see it's alive.
Output: `forecast_results.csv` / `.parquet` — one row per series per
forecasted week.

## 4. (Recommended) Check how accurate the model actually is

Before trusting the forecast, it's worth backtesting: train Prophet on
the first ~80% of weeks only, "predict" the last ~20% (which you
already have real values for), and compare predicted vs actual.

```bash
python validate_backtest.py
```

Output:
- `backtest_summary.csv` — per-series MAE / RMSE / MAPE / WAPE for both
  Demand and Inventory.
- `backtest_details.csv` — every held-out week, predicted vs actual.
- Console printout of overall accuracy (**WAPE is the number to quote**
  — MAPE can blow up to nonsense values when actual demand is near
  zero for a given week; WAPE doesn't have that problem and is the
  metric most demand-planning teams use).

Change the split with `--test_frac` (default 0.2 = last 20% of weeks
held out). This step doesn't touch or overwrite your real forecast
from step 3 — it's a separate accuracy check, safe to run any time.

## 5. (Better accuracy) LightGBM instead of Prophet

Prophet fits one model per series and only sees each series' own
history — for inventory specifically, it has no visibility into
*why* inventory changes (incoming supply, purchase orders), so it
tends to extrapolate whatever trend it saw during training and can
produce nonsense values on volatile series (we saw one series predict
-4,320 units of inventory when reality was hovering near 0).

LightGBM instead trains a **small number of global models** (one per
forecast horizon week) across **all 5,000 series at once**, and gets
to see Total Supply, Purchase Requisition, Confirmed Orders, and
Safety Stock Days as real input features — so it can actually learn
replenishment behavior instead of just extrapolating a line. It's
also much faster (minutes, not tens of minutes) since it's not
fitting 5,000+ separate models.

```bash
python build_features.py          # builds features.parquet from long_format.parquet
python train_lightgbm.py          # backtests, prints WAPE (same metric as validate_backtest.py -- directly comparable)
python train_lightgbm.py --forecast --skip_backtest   # produces the real future forecast
```

Output:
- `lgbm_backtest_summary.csv` / `lgbm_backtest_details.csv` — accuracy
  per forecast horizon (1 week out, 2 weeks out, etc.) plus overall
  WAPE, same format as the Prophet backtest for an apples-to-apples
  comparison.
- `lgbm_forecast_results.csv` — the real future forecast, same column
  layout as `forecast_results.csv` from `forecast_pipeline.py`, so you
  can feed it straight into `summarize_risk.py`:

```bash
python summarize_risk.py --input lgbm_forecast_results.csv --top 50
```

Useful flags: `--max_horizon` (default 8 weeks), `--test_frac` (default
0.2 = last 20% of weeks held out for backtesting).

Note: running `--forecast` together with the backtest in one command
can take a while (it's training everything twice) — run the backtest
first on its own to see the accuracy numbers, then run
`--forecast --skip_backtest` separately once you're happy.

## 6. Build the risk summary for your demo

```bash
python summarize_risk.py --top 50
```

Produces:
- `risk_summary.csv` — one row per series, with the earliest
  predicted stockout week (if any) in the forecast horizon.
- `top_risk_list.csv` — the N soonest-to-stockout series, ready to
  drop into a slide or dashboard.
- Console printout of at-risk counts by Region and Brand.

## Notes on the data

- The `Expected Stock Out` column in your source file is empty in
  every row — it's the field this pipeline is designed to fill in.
- Safety Stock Days varies over time for ~80% of series (it's a
  policy field, not fixed), so the forecast uses a smoothed average
  of the last 4 known weeks per series as the assumed future
  threshold. If you have an actual future safety-stock policy table,
  swap that in — it'll be more accurate than the smoothed assumption.
- About 4,000 of the 260,000 historical rows already show negative
  inventory (already-depleted stock) — worth flagging as a data
  quality/backlog issue if it comes up in Q&A.
- Historical (already known) corridor status doesn't need Prophet at
  all — it's just `Days On Hands (in days) < Safety Stock Days`,
  directly from columns already in your file. The Prophet forecast is
  specifically for the weeks *beyond* what your export already covers.

## Speeding it up further

- `--workers` defaults to all cores; if you're also doing other work
  on the machine, cap it lower.
- If you only need a subset for a live demo (e.g. one Region), filter
  `long_format.parquet` before running `forecast_pipeline.py` — it's
  a plain pandas DataFrame keyed by Region/Brand/Country/MRP/Product
  Group.
