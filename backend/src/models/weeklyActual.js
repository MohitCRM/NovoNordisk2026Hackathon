const mongoose = require("mongoose");
const { Schema } = mongoose;

const weeklyActualSchema = new Schema(
  {
    series_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Series",
      required: true,
      index: true,
    },
    week_start: {
      type: Date,
      required: true,
    },
    inventory: { type: Number, default: 0 },
    demand_for_week: { type: Number, default: 0 },
    inventory_movement: { type: Number, default: 0 },
    total_supply: { type: Number, default: 0 },
    confirmed_orders: { type: Number, default: 0 },
    packed_orders: { type: Number, default: 0 },
    ready_for_ship_orders: { type: Number, default: 0 },
    in_transit_orders: { type: Number, default: 0 },
    unconfirmed_orders: { type: Number, default: 0 },
    purchase_requisition: { type: Number, default: 0 },
    days_on_hands: { type: Number, default: 0 },
    expected_stock_out: { type: Number, default: null },
  },
  { timestamps: true }
);

// High-performance index for querying a product's history chronologically
weeklyActualSchema.index({ series_id: 1, week_start: 1 }, { unique: true });

const WeeklyActual = mongoose.model("WeeklyActual", weeklyActualSchema);

module.exports = WeeklyActual;
