const mongoose = require("mongoose");
const { Schema } = mongoose;

const demandSupplyPointSchema = new Schema(
  {
    week: { type: String, required: true },
    point: { type: Number, required: true },
    lower: { type: Number, required: true },
    upper: { type: Number, required: true },
  },
  { _id: false }
);

const dohTrajectoryPointSchema = new Schema(
  {
    week: { type: String, required: true },
    doh_point: { type: Number, required: true },
    doh_lower: { type: Number, required: true },
    doh_upper: { type: Number, required: true },
    band_point: {
      type: String,
      enum: ["healthy", "understock", "stockout_risk", "overstock"],
      required: true,
    },
    band_lower: {
      type: String,
      enum: ["healthy", "understock", "stockout_risk", "overstock"],
      required: true,
    },
    band_upper: {
      type: String,
      enum: ["healthy", "understock", "stockout_risk", "overstock"],
      required: true,
    },
  },
  { _id: false }
);

const forecastSchema = new Schema(
  {
    forecast_id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    series_id: {
      type: String,
      required: true,
      index: true,
    },
    // Week the forecast was generated FROM (e.g. "2026-W36" or "2026-08-03")
    generated_at_week: {
      type: String,
      required: true,
    },
    horizon_weeks: {
      type: Number,
      default: 8,
      required: true,
    },
    demand_forecast: [demandSupplyPointSchema],
    supply_forecast: [demandSupplyPointSchema],
    doh_trajectory: [dohTrajectoryPointSchema],
    model: {
      type: String,
      default: "chronos-t5-small",
      required: true,
    },
    refit_type: {
      type: String,
      enum: ["refresh", "full_refit"],
      default: "refresh",
    },
  },
  {
    timestamps: true,
  }
);

// High-frequency index for looking up latest forecast per series
forecastSchema.index({ series_id: 1, generated_at_week: -1 });

const Forecast = mongoose.model("Forecast", forecastSchema);

module.exports = Forecast;
