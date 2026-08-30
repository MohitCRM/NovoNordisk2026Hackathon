const mongoose = require("mongoose");
const { Schema } = mongoose;

const SeriesSchema = new Schema(
  {
    region: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    country: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    brand: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    // Raw compound field from source sheet: Brand|Platform|Pack|Strength|Category
    product_group: {
      type: String,
      required: true,
      trim: true,
    },
    // Parsed/derived clean human-readable name for UI display
    product_name: {
      type: String,
      required: true,
      trim: true,
    },
    // MRP Method (e.g., 'MRP - Method A', 'MRP - Method B', 'MRP - Method C')
    mrp_method: {
      type: String,
      required: true,
      trim: true,
    },
    // Anchors corridor bands from source sheet
    safety_stock_days: {
      type: Number,
      required: true,
    },
    // Latest week this series has data for (e.g. "2026-W36" or "2026-08-03")
    current_week: {
      type: String,
      required: true,
      trim: true,
    },
    last_updated_at: {
      type: Date,
      default: Date.now,
    },
    // Configurable corridor multipliers (extension point)
    corridor_config: {
      understock_multiplier: {
        type: Number,
        default: 0.8,
      },
      overstock_multiplier: {
        type: Number,
        default: 3.0,
      },
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for high-frequency dashboard queries
SeriesSchema.index({ region: 1, country: 1 });
SeriesSchema.index({ country: 1, current_week: 1 });

const Series = mongoose.model("Series", SeriesSchema);

module.exports = Series;
