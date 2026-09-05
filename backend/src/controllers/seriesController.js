const { Series, WeeklyActual, Forecast, Alert, Anomaly } = require("../models");
const axios = require('axios');
const crypto = require('crypto');

async function upsertAlert(alertData) {
  const existingAlert = await Alert.findOne({
    series_id: alertData.series_id,
    direction: alertData.direction,
    status: { $in: ["new", "ongoing"] }
  });

  if (existingAlert) {
    existingAlert.forecast_id = alertData.forecast_id;
    existingAlert.week_generated = alertData.week_generated;
    existingAlert.band = alertData.band;
    existingAlert.weeks_until_breach = alertData.weeks_until_breach;
    existingAlert.severity = alertData.severity;
    if (alertData.trigger_source === "anomaly_shock") {
      existingAlert.trigger_source = "anomaly_shock";
    }
    existingAlert.status = "ongoing";
    existingAlert.root_cause = alertData.root_cause;
    existingAlert.recommendation = alertData.recommendation;
    // flag remains untouched
    await existingAlert.save();
    return existingAlert;
  } else {
    const newAlert = new Alert({
      ...alertData,
      status: "new"
    });
    await newAlert.save();
    return newAlert;
  }
}

async function resolveStaleAlerts(series_id, activeDirections) {
  await Alert.updateMany({
    series_id: series_id,
    status: { $in: ["new", "ongoing"] },
    direction: { $nin: activeDirections }
  }, {
    $set: { status: "resolved" }
  });
}

// GET /series/:series_id/detail
// Returns aggregated data for the Medicine Detail drill-down view
const getSeriesDetail = async (req, res) => {
  try {
    const { series_id } = req.params;

    // 1. Fetch the master series record
    const series = await Series.findById(series_id).lean();
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    // 3. Fetch the requested forecast or the latest one
    const { forecast_id } = req.query;
    let forecast;
    if (forecast_id) {
      forecast = await Forecast.findById(forecast_id).lean();
    } else {
      forecast = await Forecast.findOne({ series_id: series._id })
        .sort({ generated_at_week: -1, createdAt: -1 })
        .lean();
    }

    // 4. Fetch the alert for this specific forecast
    let alert;
    if (forecast) {
      alert = await Alert.findOne({
        series_id: series._id.toString(),
        forecast_id: forecast._id.toString()
      }).lean();
    } else {
      alert = await Alert.findOne({
        series_id: series._id.toString(),
        status: { $in: ["new", "ongoing"] }
      }).lean();
    }

    // 5. Fetch any recent anomalies for this series
    const anomalies = await Anomaly.find({
      series_id: series._id,
      is_anomalous: true
    })
      .sort({ week: -1 })
      .limit(2)
      .lean();

    res.status(200).json({
      success: true,
      data: {
        series,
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

const detectAnomaly = async (req, res) => {
  try {
    const { series_id } = req.params;
    
    // 1. Fetch the master series record
    const series = await Series.findById(series_id).lean();
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    // 2. Fetch the latest 8 weeks of historical actuals
    const actuals = await WeeklyActual.find({ series_id: series._id })
      .sort({ week_start: -1 })
      .limit(8)
      .lean();

    // 3. Check if current week is updated
    if (actuals.length === 0) {
      return res.status(400).json({ success: false, message: "No data available for this series." });
    }
    
    // In our DB, current_week might be '2026-08-03' and actuals[0].week_start is a Date object.
    const latestActualDate = new Date(actuals[0].week_start).toISOString().split('T')[0];
    const seriesCurrentWeekDate = new Date(series.current_week).toISOString().split('T')[0];
    
    // if (latestActualDate !== seriesCurrentWeekDate) {
    //   return res.status(400).json({ success: false, message: "Current week data not yet updated. Cannot detect anomalies." });
    // }
    
    if (actuals.length < 8) {
       return res.status(400).json({ success: false, message: "Not enough historical data (need 8 weeks) to perform anomaly detection." });
    }

    // Reverse to chronological order (oldest to newest)
    actuals.reverse();

    // 4. Call Python Microservice
    const pythonPayload = {
      series_id: series._id.toString(),
      actuals: actuals.map(a => ({
        week_start: a.week_start,
        demand: a.demand_for_week,
        supply: a.total_supply
      }))
    };

    const pythonResponse = await axios.post('http://localhost:8000/detect-anomaly', pythonPayload);
    const result = pythonResponse.data;

    if (!result.success) {
      return res.status(500).json({ success: false, message: "Python service failed to calculate anomaly" });
    }

    // 5. Update Anomaly Schema in Backend
    const metricsToCheck = ['demand', 'supply'];
    const processedAnomalies = [];
    
    for (const metric of metricsToCheck) {
      const metricResult = result.data[metric];
      
      const newAnomaly = new Anomaly({
        anomaly_id: crypto.randomUUID(),
        series_id: series._id.toString(),
        week: actuals[actuals.length - 1].week_start.toISOString(),
        metric: metric,
        observed_value: metricResult.observed_value,
        rolling_mean: metricResult.rolling_mean,
        rolling_std: metricResult.rolling_std,
        z_score: metricResult.z_score,
        is_anomalous: metricResult.is_anomalous
      });
      await newAnomaly.save();
      processedAnomalies.push(newAnomaly);

      // Trigger an Alert if this metric is anomalous
      if (metricResult.is_anomalous) {
        
        // --- START REGIONAL CHECK ---
        const clusterSeries = await Series.find({ 
          region: series.region, 
          product_name: series.product_name 
        }).select('_id').lean();
        
        let anomalousCount = 1; // including the primary series
        let validSeriesCount = 1;
        
        const otherSeriesIds = clusterSeries
          .filter(s => s._id.toString() !== series._id.toString())
          .map(s => s._id);
          
        if (otherSeriesIds.length > 0) {
          const clusterPromises = otherSeriesIds.map(async (sId) => {
            const sActuals = await WeeklyActual.find({ series_id: sId }).sort({ week_start: -1 }).limit(8).lean();
            if (sActuals.length < 8) return null;
            sActuals.reverse();
            try {
              const payload = { series_id: sId.toString(), actuals: sActuals.map(a => ({ demand: a.demand_for_week, supply: a.total_supply })) };
              const response = await axios.post('http://localhost:8000/detect-anomaly', payload);
              if (response.data && response.data.success) {
                return response.data.data[metric]?.is_anomalous;
              }
            } catch (err) { return null; }
            return null;
          });
          
          const clusterResults = await Promise.all(clusterPromises);
          for (const isAnom of clusterResults) {
            if (isAnom !== null) {
              validSeriesCount++;
              if (isAnom) anomalousCount++;
            }
          }
        }
        
        const anomalousPct = validSeriesCount > 1 ? anomalousCount / validSeriesCount : 0;
        const isSystemic = anomalousPct > 0.25;
        // --- END REGIONAL CHECK ---

        const forecast = await Forecast.findOne({ series_id: series._id }).sort({ generated_at_week: -1, createdAt: -1 }).lean();
        const forecast_id = forecast ? forecast._id.toString() : "N/A";
        
        let direction = "understocking";
        if (metric === "demand") direction = metricResult.z_score > 0 ? "understocking" : "overstocking";
        if (metric === "supply") direction = metricResult.z_score < 0 ? "understocking" : "overstocking";
        
        if (isSystemic) {
          await upsertAlert({
            series_id: series._id.toString(),
            forecast_id: forecast_id,
            week_generated: actuals[actuals.length - 1].week_start.toISOString(),
            band: direction === "understocking" ? "stockout_risk" : "overstock", 
            direction: direction,
            weeks_until_breach: 0,
            severity: "critical",
            trigger_source: "anomaly_shock",
            root_cause: {
               label: "external_demand_shock",
               explanation: `${Math.round(anomalousPct * 100)}% of series in this region show a comparable ${metric} spike this week — this looks systemic, not specific to this product.`,
               evidence: { field: "region_series_anomalous_pct", value: anomalousPct, threshold: 0.25 },
               confidence: "high"
            },
            recommendation: {
               action_type: "hold_for_review",
               quantity: null,
               justification: `${metric.charAt(0).toUpperCase() + metric.slice(1)} statistics just broke — the standard reorder formula assumes stable conditions that no longer hold. Route to a human before ordering.`,
               confidence: "high"
            }
          });
        } else {
          await upsertAlert({
            series_id: series._id.toString(),
            forecast_id: forecast_id,
            week_generated: actuals[actuals.length - 1].week_start.toISOString(),
            band: direction === "understocking" ? "stockout_risk" : "overstock", 
            direction: direction,
            weeks_until_breach: 0,
            severity: "critical",
            trigger_source: "anomaly_shock",
            root_cause: {
               label: "external_demand_shock", // Kept generic for anomaly if not systemic
               explanation: `Anomaly detected in ${metric} (Z-score: ${metricResult.z_score.toFixed(2)})`,
               evidence: { field: metric, value: metricResult.observed_value, threshold: metricResult.rolling_mean },
               confidence: "high"
            },
            recommendation: {
               action_type: "hold_for_review",
               quantity: null,
               justification: `Significant anomaly in ${metric} detected. Manual review required.`,
               confidence: "high"
            }
          });
        }
      }
    }

    return res.status(200).json({
      success: true,
      message: "Anomaly detection complete (and alerts generated if anomalous)",
      data: processedAnomalies
    });

  } catch (error) {
    console.error(`Error detecting anomaly for series ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getSeriesForecast = async (req, res) => {
  try {
    const { series_id } = req.params;
    const series = await Series.findById(series_id).lean();
    if (!series) return res.status(404).json({ success: false, message: "Series not found" });

    const forecast = await Forecast.findOne({ series_id: series._id })
      .sort({ generated_at_week: -1, createdAt: -1 })
      .lean();

    res.status(200).json({ success: true, data: forecast });
  } catch (error) {
    console.error(`Error fetching forecast for ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const refreshSeriesForecast = async (req, res) => {
  try {
    const { series_id } = req.params;
    const series = await Series.findById(series_id).lean();
    if (!series) return res.status(404).json({ success: false, message: "Series not found" });

    // Call python microservice
    const pythonPayload = {
      series_id: series_id,
      region: series.region,
      brand: series.brand,
      country: series.country,
      mrp: series.mrp_method,
      product_group: series.product_group
    };
    const pythonResponse = await axios.post('http://localhost:8000/refresh-single-forecast', pythonPayload);
    const result = pythonResponse.data;

    if (!result.success) {
      return res.status(500).json({ success: false, message: "Python service failed to refresh forecast" });
    }

    const { forecasts, generated_at_week } = result;
    
    const demand_forecast = [];
    const supply_forecast = [];
    const doh_trajectory = [];
    
    for (const f of forecasts) {
      demand_forecast.push({
        week: f.week,
        point: f.demand.point,
        lower: f.demand.lower,
        upper: f.demand.upper
      });
      supply_forecast.push({
        week: f.week,
        point: f.supply.point,
        lower: f.supply.lower,
        upper: f.supply.upper
      });
      doh_trajectory.push({
        week: f.week,
        doh_point: f.doh.doh_point,
        doh_lower: f.doh.doh_lower,
        doh_upper: f.doh.doh_upper,
        band_point: f.doh.band_point,
        band_lower: f.doh.band_lower,
        band_upper: f.doh.band_upper
      });
    }

    // Create a NEW forecast document to preserve history
    const newForecast = new Forecast({
      series_id: series._id,
      method: "lightgbm_quantile",
      generated_at_week: generated_at_week || series.current_week,
      horizon_weeks: 12,
      demand_forecast: demand_forecast,
      supply_forecast: supply_forecast,
      doh_trajectory: doh_trajectory,
      model_registry_id: "lightgbm-quantile-v1-refreshed"
    });
    
    await newForecast.save();

    res.status(200).json({ success: true, message: "Forecast refreshed successfully", data: newForecast });
  } catch (error) {
    console.error(`Error refreshing forecast for ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const generateInsights = async (req, res) => {
  try {
    const { series_id } = req.params;
    const series = await Series.findById(series_id).lean();
    if (!series) return res.status(404).json({ success: false, message: "Series not found" });

    const forecast = await Forecast.findOne({ series_id: series._id })
      .sort({ generated_at_week: -1, createdAt: -1 })
      .lean();

    if (!forecast) return res.status(404).json({ success: false, message: "Forecast not found" });

    const { detectAlertsFromTrajectory, analyzeRootCause, buildRecommendation, rollingStats } = require("./alertController");
    
    // 1. Detect alerts from the DOH trajectory
    const rawAlerts = detectAlertsFromTrajectory(forecast.doh_trajectory);
    
    // 2. Fetch history for RCA
    const actuals = await WeeklyActual.find({ series_id: series._id })
        .sort({ week_start: -1 })
        .limit(12).lean();
        
    const latestActual = actuals[0] || {};
    const history = actuals.slice(1);
    const demandStats = rollingStats(history, "demand_for_week") || { mean: 0, std: 0 };
    
    const savedAlerts = [];
    const activeDirections = [];
    
    // 3. Process each alert through the logic engine and upsert it
    for (const raw of rawAlerts) {
      activeDirections.push(raw.direction);
      const rootCause = await analyzeRootCause({ seriesId: series._id, direction: raw.direction });
      let projectedDOH = 0;
      const trajectoryPoint = forecast.doh_trajectory[raw.weeks_until_breach - 1];
      const demandPoint = forecast.demand_forecast[raw.weeks_until_breach - 1];
      const supplyPoint = forecast.supply_forecast[raw.weeks_until_breach - 1];
      if (trajectoryPoint) {
        if (raw.direction === "understocking") {
          if (raw.severity === "critical") projectedDOH = trajectoryPoint.doh_upper;
          else if (raw.severity === "firm") projectedDOH = trajectoryPoint.doh_point;
          else if (raw.severity === "soft") projectedDOH = trajectoryPoint.doh_lower;
        } else {
          if (raw.severity === "critical") projectedDOH = trajectoryPoint.doh_lower;
          else if (raw.severity === "firm") projectedDOH = trajectoryPoint.doh_point;
          else if (raw.severity === "soft") projectedDOH = trajectoryPoint.doh_upper;
        }
      }
      const recommendation = buildRecommendation({ 
        rootCause, 
        direction: raw.direction, 
        demandStats, 
        safetyStockDays: series.safety_stock_days, 
        projectedDOH,
        severity: raw.severity,
        trajectoryPoint,
        demandPoint,
        supplyPoint
      });
      
      const saved = await upsertAlert({
        series_id: series._id.toString(),
        forecast_id: forecast._id.toString(),
        week_generated: forecast.generated_at_week,
        band: raw.band,
        direction: raw.direction,
        weeks_until_breach: raw.weeks_until_breach,
        severity: raw.severity,
        trigger_source: "forecast",
        root_cause: rootCause,
        recommendation
      });
      savedAlerts.push(saved);
    }
    
    // 4. Resolve any open alerts that didn't trigger this time
    await resolveStaleAlerts(series._id.toString(), activeDirections);

    res.status(200).json({ success: true, data: { forecast, alerts: savedAlerts } });
  } catch (error) {
    console.error(`Error generating insights for ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const addWeeklyActual = async (req, res) => {
  try {
    const { series_id } = req.params;
    const series = await Series.findById(series_id);
    
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    const { week_start, ...data } = req.body;
    
    if (!week_start) {
      return res.status(400).json({ success: false, message: "week_start is required" });
    }

    const newActual = new WeeklyActual({
      series_id: series._id,
      week_start: new Date(week_start),
      ...data
    });

    await newActual.save();

    // Update current_week in series
    series.current_week = new Date(week_start).toISOString().split('T')[0];
    await series.save();

    res.status(201).json({ success: true, message: "Weekly actual added successfully", data: newActual });
  } catch (error) {
    console.error(`Error adding weekly actual for series ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getAllWeeklyActuals = async (req, res) => {
  try {
    const { series_id } = req.params;
    const series = await Series.findById(series_id);
    
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    const actuals = await WeeklyActual.find({ series_id: series._id })
      .sort({ week_start: -1 })
      .lean();

    res.status(200).json({ success: true, data: actuals });
  } catch (error) {
    console.error(`Error fetching all weekly actuals for series ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getRegions = async (req, res) => {
  try {
    const regions = await Series.distinct('region');
    res.status(200).json({ success: true, data: regions });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getCountriesByRegion = async (req, res) => {
  try {
    const { region } = req.params;
    const countries = await Series.distinct('country', { region: new RegExp(`^${region}$`, 'i') });
    res.status(200).json({ success: true, data: countries });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getSeriesByCountry = async (req, res) => {
  try {
    const { country } = req.params;
    const seriesList = await Series.find({ country: new RegExp(`^${country}$`, 'i') })
                                 .select('_id product_name brand mrp_method safety_stock_days')
                                 .lean();
    
    const mapped = seriesList.map(s => ({
      ...s,
      series_id: s._id.toString()
    }));
    
    res.status(200).json({ success: true, data: mapped });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getAllSeries = async (req, res) => {
  try {
    const seriesList = await Series.find({})
                                 .select('_id product_name country')
                                 .lean();
                                 
    const mapped = seriesList.map(s => ({
      ...s,
      series_id: s._id.toString()
    }));
    
    res.status(200).json({ success: true, data: mapped });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const generateAllAlerts = async (req, res) => {
  try {
    const allSeries = await Series.find({}).lean();
    let totalAlerts = 0;
    
    const { detectAlertsFromTrajectory, analyzeRootCause, buildRecommendation, rollingStats } = require("./alertController");

    for (const series of allSeries) {
      const forecast = await Forecast.findOne({ series_id: series._id })
        .sort({ generated_at_week: -1, createdAt: -1 })
        .lean();

      if (!forecast) continue;

      const rawAlerts = detectAlertsFromTrajectory(forecast.doh_trajectory);
      
      const actuals = await WeeklyActual.find({ series_id: series._id })
          .sort({ week_start: -1 })
          .limit(12).lean();
          
      const latestActual = actuals[0] || {};
      const history = actuals.slice(1);
      const demandStats = rollingStats(history, "demand_for_week") || { mean: 0, std: 0 };
      
      const activeDirections = [];
      
      for (const raw of rawAlerts) {
        activeDirections.push(raw.direction);
        const rootCause = await analyzeRootCause({ seriesId: series._id, direction: raw.direction });
        let projectedDOH = 0;
        const trajectoryPoint = forecast.doh_trajectory[raw.weeks_until_breach - 1];
        const demandPoint = forecast.demand_forecast[raw.weeks_until_breach - 1];
        const supplyPoint = forecast.supply_forecast[raw.weeks_until_breach - 1];
        if (trajectoryPoint) {
          if (raw.direction === "understocking") {
            if (raw.severity === "critical") projectedDOH = trajectoryPoint.doh_upper;
            else if (raw.severity === "firm") projectedDOH = trajectoryPoint.doh_point;
            else if (raw.severity === "soft") projectedDOH = trajectoryPoint.doh_lower;
          } else {
            if (raw.severity === "critical") projectedDOH = trajectoryPoint.doh_lower;
            else if (raw.severity === "firm") projectedDOH = trajectoryPoint.doh_point;
            else if (raw.severity === "soft") projectedDOH = trajectoryPoint.doh_upper;
          }
        }
        const recommendation = buildRecommendation({ 
          rootCause, 
          direction: raw.direction, 
          demandStats, 
          safetyStockDays: series.safety_stock_days, 
          projectedDOH,
          severity: raw.severity,
          trajectoryPoint,
          demandPoint,
          supplyPoint
        });
        
        await upsertAlert({
          series_id: series._id.toString(),
          forecast_id: forecast._id.toString(),
          week_generated: forecast.generated_at_week,
          band: raw.band,
          direction: raw.direction,
          weeks_until_breach: raw.weeks_until_breach,
          severity: raw.severity,
          trigger_source: "forecast",
          root_cause: rootCause,
          recommendation
        });
        totalAlerts++;
      }
      
      await resolveStaleAlerts(series._id.toString(), activeDirections);
    }

    res.status(200).json({ success: true, message: `Successfully generated active alerts across all series. Total active alerts: ${totalAlerts}` });
  } catch (error) {
    console.error(`Error generating all alerts:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const deleteWeeklyActual = async (req, res) => {
  try {
    const { series_id, actual_id } = req.params;
    const series = await Series.findById(series_id);
    
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    const deletedActual = await WeeklyActual.findByIdAndDelete(actual_id);
    
    if (!deletedActual) {
      return res.status(404).json({ success: false, message: "Weekly actual not found" });
    }

    res.status(200).json({ success: true, message: "Weekly actual deleted successfully" });
  } catch (error) {
    console.error(`Error deleting weekly actual ${req.params.actual_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const updateWeeklyActual = async (req, res) => {
  try {
    const { series_id, actual_id } = req.params;
    const series = await Series.findById(series_id);
    
    if (!series) {
      return res.status(404).json({ success: false, message: "Series not found" });
    }

    const { week_start, ...updateData } = req.body;
    // Don't allow changing the week_start through this endpoint
    
    const updatedActual = await WeeklyActual.findByIdAndUpdate(
      actual_id,
      { $set: updateData },
      { new: true }
    );
    
    if (!updatedActual) {
      return res.status(404).json({ success: false, message: "Weekly actual not found" });
    }

    res.status(200).json({ success: true, message: "Weekly actual updated successfully", data: updatedActual });
  } catch (error) {
    console.error(`Error updating weekly actual ${req.params.actual_id}:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const generateAllForecasts = async (req, res) => {
  try {
    const allSeries = await Series.find({}).lean();
    let successCount = 0;
    
    // Process sequentially to avoid overwhelming the python server in MVP
    for (const series of allSeries) {
      const pythonPayload = {
        series_id: series.series_id,
        region: series.region,
        brand: series.brand,
        country: series.country,
        mrp: series.mrp_method,
        product_group: series.product_group
      };
      
      try {
        const pythonResponse = await axios.post('http://localhost:8000/refresh-single-forecast', pythonPayload);
        const result = pythonResponse.data;

        if (result.success) {
          const { forecasts, generated_at_week } = result;
          
          const demand_forecast = [];
          const supply_forecast = [];
          const doh_trajectory = [];
          
          for (const f of forecasts) {
            demand_forecast.push({ week: f.week, point: f.demand.point, lower: f.demand.lower, upper: f.demand.upper });
            supply_forecast.push({ week: f.week, point: f.supply.point, lower: f.supply.lower, upper: f.supply.upper });
            doh_trajectory.push({ week: f.week, doh_point: f.doh.doh_point, doh_lower: f.doh.doh_lower, doh_upper: f.doh.doh_upper, band_point: f.doh.band_point, band_lower: f.doh.band_lower, band_upper: f.doh.band_upper });
          }

          const newForecast = new Forecast({
            series_id: series._id,
            method: "lightgbm_quantile",
            generated_at_week: generated_at_week || series.current_week,
            horizon_weeks: 12,
            demand_forecast: demand_forecast,
            supply_forecast: supply_forecast,
            doh_trajectory: doh_trajectory,
            model_registry_id: "lightgbm-quantile-v1-refreshed"
          });
          
          await newForecast.save();
          successCount++;
        }
      } catch (err) {
        console.error(`Failed to refresh forecast for ${series.series_id}`, err.message);
      }
    }

    res.status(200).json({ success: true, message: `Successfully refreshed forecasts for ${successCount} out of ${allSeries.length} series.` });
  } catch (error) {
    console.error(`Error generating all forecasts:`, error);
    res.status(500).json({ success: false, message: "Server Error", error: error.message });
  }
};

const getForecasts = async (req, res) => {
  try {
    const forecasts = await Forecast.find({ series_id: req.params.series_id })
      .sort({ createdAt: -1 })
      .lean();
    res.status(200).json({ success: true, data: forecasts });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const deleteForecast = async (req, res) => {
  try {
    const { forecast_id } = req.params;
    await Forecast.findByIdAndDelete(forecast_id);
    const Alert = require("../models/alert");
    await Alert.deleteMany({ forecast_id });
    res.status(200).json({ success: true, message: "Forecast and associated alerts deleted." });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const runPipeline = async (req, res) => {
  try {
    const { series_id } = req.params;
    
    // 1. We would typically run refresh forecast, anomaly, and insights here.
    // For simplicity, we can do them sequentially by mocking the req/res.
    // Or just fetch python, save forecast, run alert generation.
    
    // Since this is a hackathon shortcut, let's just use axios to hit our own endpoints:
    const baseUrl = `http://localhost:${process.env.PORT || 3000}/series/${series_id}`;
    
    // Refresh Forecast
    await axios.post(`${baseUrl}/refresh-forecast`);
    
    // Detect Anomaly
    await axios.post(`${baseUrl}/detect-anomaly`);
    
    // Generate Insights (Alerts)
    await axios.get(`${baseUrl}/insights`);

    res.status(200).json({ success: true, message: "Pipeline executed successfully" });
  } catch (error) {
    console.error(`Pipeline error for ${req.params.series_id}:`, error);
    res.status(500).json({ success: false, message: "Pipeline failed", error: error.message });
  }
};

module.exports = {
  getSeriesDetail,
  detectAnomaly,
  getSeriesForecast,
  refreshSeriesForecast,
  generateInsights,
  addWeeklyActual,
  getAllWeeklyActuals,
  updateWeeklyActual,
  deleteWeeklyActual,
  getRegions,
  getCountriesByRegion,
  getSeriesByCountry,
  getAllSeries,
  generateAllAlerts,
  generateAllForecasts,
  getForecasts,
  deleteForecast,
  runPipeline
};

