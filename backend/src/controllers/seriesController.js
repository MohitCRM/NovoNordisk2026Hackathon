const { Series, WeeklyActual, Forecast, Alert, Anomaly } = require("../models");

// GET /series/:series_id/detail
// Returns aggregated data for the Medicine Detail drill-down view
const getSeriesDetail = async (req, res) => {
  try {
    const { series_id } = req.params;

    // 1. Fetch the master series record
    const series = await Series.findOne({ series_id }).lean();
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    // 2. Fetch the last 12 weeks of historical actuals
    const actuals = await WeeklyActual.find({ series_id: series._id })
      .sort({ week_start: -1 })
      .limit(12)
      .lean();
    // Reverse to chronological order
    actuals.reverse();

    // 3. Fetch the latest forecast run for this series
    const forecast = await Forecast.findOne({ series_id })
      .sort({ generated_at_week: -1 })
      .lean();

    // 4. Fetch the active alert for this series
    const alert = await Alert.findOne({
      series_id,
      status: { $in: ["new", "ongoing"] }
    }).lean();

    // 5. Fetch any recent anomalies for this series
    const anomalies = await Anomaly.find({
      series_id,
      is_anomalous: true
    })
      .sort({ week: -1 })
      .limit(2)
      .lean();

    res.status(200).json({
      success: true,
      data: {
        series,
        actuals,
        forecast: forecast || null,
        alert: alert || null,
        anomalies: anomalies || []
      }
    });
  } catch (error) {
    console.error(`Error fetching detail for series ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

module.exports = {
  getSeriesDetail,
};
