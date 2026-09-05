const express = require("express");
const router = express.Router();
const { getSeriesDetail, detectAnomaly, getSeriesForecast, refreshSeriesForecast, generateInsights, addWeeklyActual, getAllWeeklyActuals, updateWeeklyActual, getRegions, getCountriesByRegion, getSeriesByCountry, getAllSeries, generateAllAlerts, generateAllForecasts, deleteWeeklyActual, runPipeline, getForecasts, deleteForecast } = require("../controllers/seriesController");

// Global bulk alerts endpoint (Must be defined before /:series_id to avoid matching issues)
router.post("/generate-all-alerts", generateAllAlerts);
router.post("/generate-all-forecasts", generateAllForecasts);

// Matches /series/:series_id/detail
router.get("/:series_id/detail", getSeriesDetail);

// Matches /series/:series_id/detect-anomaly
router.post("/:series_id/detect-anomaly", detectAnomaly);

// Matches /series/:series_id/forecast
router.get("/:series_id/forecast", getSeriesForecast);

// Matches /series/:series_id/refresh-forecast
router.post("/:series_id/refresh-forecast", refreshSeriesForecast);

// Matches /series/:series_id/insights
router.get("/:series_id/insights", generateInsights);

// Forecast History Routes
router.post("/:series_id/run-pipeline", runPipeline);
router.get("/:series_id/forecasts", getForecasts);
router.delete("/:series_id/forecasts/:forecast_id", deleteForecast);

// Matches /series/:series_id/actuals
router.post("/:series_id/actuals", addWeeklyActual);
router.get("/:series_id/actuals", getAllWeeklyActuals);
router.put("/:series_id/actuals/:actual_id", updateWeeklyActual);
router.delete("/:series_id/actuals/:actual_id", deleteWeeklyActual);

// Hierarchy routes
router.get("/hierarchy/regions", getRegions);
router.get("/hierarchy/regions/:region/countries", getCountriesByRegion);
router.get("/hierarchy/countries/:country/series", getSeriesByCountry);
router.get("/hierarchy/all", getAllSeries);

module.exports = router;
