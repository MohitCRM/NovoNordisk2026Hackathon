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
    series_id: {
      type: Schema.Types.ObjectId,
      ref: 'Series',
      required: true,
      index: true,
    },
    generated_at_week: {
      type: String,
      required: true,
    },
    horizon_weeks: {
      type: Number,
      required: true,
      default: 12
    },
    method: {
      type: String,
      enum: ["lightgbm_quantile", "chronos_zero_shot"],
      required: true
    },
    multistep_strategy: {
      type: String,
      enum: ["direct", "recursive", null],
      default: null
    },
    model_registry_id: {
      type: String,
      default: null
    },
    demand_forecast: [demandSupplyPointSchema],
    supply_forecast: [demandSupplyPointSchema],
    doh_trajectory: [dohTrajectoryPointSchema],
  },
  {
    timestamps: true,
  }
);

// High-frequency index for looking up latest forecast per series
forecastSchema.index({ series_id: 1, generated_at_week: -1 });

const Forecast = mongoose.model("Forecast", forecastSchema);

module.exports = Forecast;