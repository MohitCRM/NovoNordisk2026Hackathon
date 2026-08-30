const mongoose = require("mongoose");
const { Schema } = mongoose;

const anomalySchema = new Schema(
  {
    anomaly_id: {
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
    week: {
      type: String,
      required: true,
      index: true,
    },
    metric: {
      type: String,
      enum: ["demand", "supply"],
      required: true,
    },
    observed_value: {
      type: Number,
      required: true,
    },
    rolling_mean: {
      type: Number,
      required: true,
    },
    rolling_std: {
      type: Number,
      required: true,
    },
    z_score: {
      type: Number,
      required: true,
    },
    is_anomalous: {
      type: Boolean,
      required: true, // true if |z_score| > 2.5
    },
    computed_at: {
      type: Date,
      default: Date.now,
    },
    // Extension points for post-MVP
    cusum_score: {
      type: Number,
    },
    trend_flag: {
      type: String,
      enum: ["none", "gradual_drift"],
      default: "none",
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast lookup of anomalies by series and week
anomalySchema.index({ series_id: 1, week: -1 });
anomalySchema.index({ is_anomalous: 1, week: -1 });

const Anomaly = mongoose.model("Anomaly", anomalySchema);

module.exports = Anomaly;
