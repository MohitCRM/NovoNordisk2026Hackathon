const mongoose = require("mongoose");
const { Schema } = mongoose;

const rootCauseSchema = new Schema(
  {
    label: {
      type: String,
      enum: [
        "demand_spike",
        "demand_drop",
        "supply_shortfall",
        "po_conversion_failure",
        "pipeline_bottleneck",
        "chronic_undersupply",
        "external_demand_shock",
        "undetermined",
      ],
      required: true,
    },
    explanation: {
      type: String,
      required: true,
    },
    evidence: {
      field: { type: String, required: true }, // e.g. 'unconfirmed_orders'
      value: { type: Number, required: true },
      threshold: { type: Number, required: true },
      mean: { type: Number },
      std: { type: Number }
    },
    confidence: {
      type: String,
      enum: ["high", "medium", "low"],
      default: "high",
    },
  },
  { _id: false }
);

const recommendationSchema = new Schema(
  {
    action_type: {
      type: String,
      enum: ["reorder", "escalate_po", "escalate_pipeline", "hold_for_review"],
      required: true,
    },
    quantity: {
      type: Number,
      default: null, // populated only for action_type = 'reorder'
    },
    justification: {
      type: String,
      required: true,
    },
    confidence: {
      type: String,
      enum: ["high", "medium", "low"],
      default: "high",
    },
    math_breakdown: {
      gap_days: { type: Number },
      daily_demand: { type: Number },
      weekly_demand: { type: Number },
      projected_inventory: { type: Number },
      projected_doh: { type: Number },
      safety_stock: { type: Number }
    }
  },
  { _id: false }
);

const flagSchema = new Schema(
  {
    flagged: {
      type: Boolean,
      default: false,
    },
    flagged_at: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const alertSchema = new Schema(
  {
    series_id: {
      type: String,
      required: true,
      index: true,
    },
    forecast_id: {
      type: String,
      required: true,
      index: true,
    },
    week_generated: {
      type: String,
      required: true,
    },
    band: {
      type: String,
      enum: ["understock", "stockout_risk", "overstock"],
      required: true,
    },
    direction: {
      type: String,
      enum: ["understocking", "overstocking"],
      required: true,
    },
    weeks_until_breach: {
      type: Number,
      required: true,
    },
    severity: {
      type: String,
      enum: ["soft", "firm", "critical"],
      required: true,
    },
    trigger_source: {
      type: String,
      enum: ["forecast", "anomaly_shock"],
      required: true,
    },
    status: {
      type: String,
      enum: ["new", "ongoing", "resolved"],
      default: "new",
      required: true,
      index: true,
    },
    root_cause: {
      type: rootCauseSchema,
      required: true,
    },
    recommendation: {
      type: recommendationSchema,
      required: true,
    },
    flag: {
      type: flagSchema,
      default: () => ({ flagged: false, flagged_at: null }),
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast querying open alerts by series and status
alertSchema.index({ series_id: 1, direction: 1, status: 1 });
alertSchema.index({ status: 1, severity: 1, weeks_until_breach: 1 });

const Alert = mongoose.model("Alert", alertSchema);

module.exports = Alert;
