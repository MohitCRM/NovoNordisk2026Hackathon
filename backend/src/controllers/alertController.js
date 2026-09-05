// ============================================================
// alertDetector.js
// Pure function -- no DB access, no Mongoose. Takes a
// doh_trajectory array (matching your Forecast schema exactly)
// and returns 0, 1, or 2 alert candidates.
//
// DESIGN RULE: weeks_until_breach always answers "when does the
// EXPECTED (point) case start breaching" -- severity is a SEPARATE
// signal for how robust that breach is. It only falls back to the
// soft-tier bound's week in the rare case the point forecast never
// breaches at all within the horizon (pure soft alert).
// ============================================================

const UNDER_BAD = new Set(["understock", "stockout_risk"]);
const OVER_BAD = new Set(["overstock"]);

function detectAlertsFromTrajectory(dohTrajectory) {
  const alerts = [];

  const understock = findSeverity(dohTrajectory, "band_upper", "band_point", "band_lower", UNDER_BAD);
  if (understock) {
    alerts.push({ direction: "understocking", ...understock });
  }

  const overstock = findSeverity(dohTrajectory, "band_lower", "band_point", "band_upper", OVER_BAD);
  if (overstock) {
    alerts.push({ direction: "overstocking", ...overstock });
  }

  return alerts;
}

function findSeverity(trajectory, extremeField, pointField, softField, badBands) {
  const extremeHit = firstMatch(trajectory, extremeField, badBands);
  const pointHit = firstMatch(trajectory, pointField, badBands);
  const softHit = firstMatch(trajectory, softField, badBands);

  if (!pointHit && !softHit) return null;

  const severity = extremeHit ? "critical" : pointHit ? "firm" : "soft";
  const decidingHit = pointHit || softHit; // decidingHit.band is ALREADY the correct
  // triggering band for this direction --
  // no need to re-derive from band_point,
  // which may belong to the OTHER direction
  // in a both-directions-fire case.

  return {
    severity,
    weeks_until_breach: decidingHit.index + 1,
    band: decidingHit.band,
  };
}

function firstMatch(trajectory, fieldName, badBands) {
  for (let i = 0; i < trajectory.length; i++) {
    const band = trajectory[i][fieldName];
    if (badBands.has(band)) return { index: i, band };
  }
  return null;
}

// ============================================================
// rootCauseEngine.js
//
// IMPORTANT: this reads ACTUAL pipeline data (WeeklyActual docs),
// never the forecast/doh_trajectory. Band computation answers
// "when/how bad" -- this answers "why", using a completely
// separate data source, which is why it's a separate module.
//
// ASSUMPTION: requires a WeeklyActual model (not provided in your
// pasted schemas) storing weekly actuals per series: demand,
// total_supply, confirmed, packed, ready, in_transit, unconfirmed,
// purchase_requisition, inventory, inventory_movement, week.
// Adjust the model name/fields below to match your real collection.
// ============================================================

const WeeklyActual = require("../models/weeklyActual");

const BREADTH_THRESHOLD = 0.25;
const DEMAND_ZSCORE_THRESHOLD = 2;
const SUPPLY_SHORTFALL_PCT = 0.15;
const PO_STUCK_WEEKS = 2;
const PIPELINE_STUCK_WEEKS = 2;
const CHRONIC_WEEKS = 6;

/**
 * @param {ObjectId|string} seriesId
 * @param {"understocking"|"overstocking"} direction
 * @param {number} [regionBreadthPct] - precomputed by the caller (see generateAlerts.js),
 *   the fraction of OTHER series in this region that also have a breach this cycle.
 */
async function analyzeRootCause({ seriesId, direction, regionBreadthPct }) {
  // RULE 1 -- breadth check runs FIRST, ahead of every single-series rule.
  // This is what correctly reclassifies a regional shock instead of labeling
  // every affected series as an isolated demand_spike.
  if (regionBreadthPct !== undefined && regionBreadthPct > BREADTH_THRESHOLD) {
    return {
      label: "external_demand_shock",
      explanation: `${Math.round(regionBreadthPct * 100)}% of series in this region show a comparable breach this week -- this looks systemic, not specific to this product.`,
      evidence: { field: "region_series_anomalous_pct", value: regionBreadthPct, threshold: BREADTH_THRESHOLD },
      confidence: "high",
    };
  }

  const actuals = await WeeklyActual.find({ series_id: seriesId })
    .sort({ week_start: -1 })
    .limit(12)
    .lean();

  if (!actuals.length) {
    return undeterminedRootCause("no_actuals_available");
  }

  const latest = actuals[0];
  const history = actuals.slice(1); // excludes latest, used to build rolling stats

  // RULE 2 -- demand spike (understocking only)
  if (direction === "understocking") {
    const demandStats = rollingStats(history, "demand_for_week");
    const threshold = demandStats ? demandStats.mean + DEMAND_ZSCORE_THRESHOLD * demandStats.std : null;
    if (demandStats && latest.demand_for_week > threshold) {
      return {
        label: "demand_spike",
        explanation: `Actual demand (${latest.demand_for_week}) breached the upper statistical threshold (${threshold.toFixed(1)}) -- a real spike, not normal variation.`,
        evidence: { field: "demand_for_week", value: latest.demand_for_week, threshold, mean: demandStats.mean, std: demandStats.std },
        confidence: "high",
      };
    }
  }

  // RULE 3 -- demand drop (overstocking only)
  if (direction === "overstocking") {
    const demandStats = rollingStats(history, "demand_for_week");
    const threshold = demandStats ? demandStats.mean - DEMAND_ZSCORE_THRESHOLD * demandStats.std : null;
    if (demandStats && latest.demand_for_week < threshold) {
      return {
        label: "demand_drop",
        explanation: `Actual demand (${latest.demand_for_week}) breached the lower statistical threshold (${threshold.toFixed(1)}) while supply kept arriving on schedule.`,
        evidence: { field: "demand_for_week", value: latest.demand_for_week, threshold, mean: demandStats.mean, std: demandStats.std },
        confidence: "medium",
      };
    }
  }

  // RULE 4 -- supply shortfall (understocking only)
  if (direction === "understocking") {
    const expectedSupply = (latest.confirmed_orders || 0) + (latest.packed_orders || 0) + (latest.ready_for_ship_orders || 0) + (latest.in_transit_orders || 0);
    const threshold = expectedSupply * (1 - SUPPLY_SHORTFALL_PCT);
    if (expectedSupply > 0 && latest.total_supply < threshold) {
      return {
        label: "supply_shortfall",
        explanation: `Actual supply (${latest.total_supply}) came in well below what was already committed in the pipeline (${expectedSupply}).`,
        evidence: { field: "total_supply", value: latest.total_supply, threshold },
        confidence: "high",
      };
    }
  }

  // RULE 5 -- PO conversion failure
  const unconfirmedStuck = isStaticOrGrowing(actuals, "unconfirmed_orders", PO_STUCK_WEEKS);
  if (unconfirmedStuck.stuck && latest.unconfirmed_orders > 0) {
    return {
      label: "po_conversion_failure",
      explanation: `${latest.unconfirmed_orders} unconfirmed orders haven't converted to confirmed in ${unconfirmedStuck.weeks} weeks.`,
      evidence: { field: "unconfirmed_orders_static_weeks", value: unconfirmedStuck.weeks, threshold: PO_STUCK_WEEKS },
      confidence: "high",
    };
  }

  // RULE 6 -- pipeline bottleneck
  const pipelineStuck = isStaticOrGrowing(actuals, (a) => (a.packed_orders || 0) + (a.ready_for_ship_orders || 0), PIPELINE_STUCK_WEEKS);
  if (pipelineStuck.stuck && (latest.packed_orders + latest.ready_for_ship_orders) > 0) {
    return {
      label: "pipeline_bottleneck",
      explanation: `${latest.packed_orders + latest.ready_for_ship_orders} units are sitting in Packed/Ready and haven't moved to In-transit in ${pipelineStuck.weeks} weeks.`,
      evidence: { field: "packed_plus_ready_static_weeks", value: pipelineStuck.weeks, threshold: PIPELINE_STUCK_WEEKS },
      confidence: "medium",
    };
  }

  // RULE 7 -- chronic undersupply (understocking only)
  if (direction === "understocking") {
    const negativeStreak = consecutiveNegative(actuals, "inventory_movement", CHRONIC_WEEKS);
    if (negativeStreak >= CHRONIC_WEEKS) {
      return {
        label: "chronic_undersupply",
        explanation: `Supply has trailed demand for ${negativeStreak} straight weeks -- a slow structural gap, not a single bad week.`,
        evidence: { field: "inventory_movement_negative_weeks", value: negativeStreak, threshold: CHRONIC_WEEKS },
        confidence: "medium",
      };
    }
  }

  // RULE 8 -- default
  return undeterminedRootCause("no_rule_matched");
}

function undeterminedRootCause(reasonCode) {
  return {
    label: "undetermined",
    explanation: "No specific cause matched the known patterns -- flagged for manual review.",
    evidence: { field: reasonCode, value: 0, threshold: 0 },
    confidence: "low",
  };
}

function rollingStats(actuals, field) {
  if (!actuals.length) return null;
  const values = actuals.map((a) => a[field]);
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

// Checks if a field (or derived value) has been flat-or-increasing for `weeks`
// consecutive periods, walking BACKWARD from the most recent (index 0 = latest).
function isStaticOrGrowing(actualsDescending, fieldOrFn, weeks) {
  const getVal = typeof fieldOrFn === "function" ? fieldOrFn : (a) => a[fieldOrFn];
  if (actualsDescending.length < weeks + 1) return { stuck: false, weeks: 0 };
  let staticWeeks = 0;
  for (let i = 0; i < weeks; i++) {
    if (getVal(actualsDescending[i]) >= getVal(actualsDescending[i + 1])) {
      staticWeeks++;
    } else {
      break;
    }
  }
  return { stuck: staticWeeks >= weeks, weeks: staticWeeks };
}

function consecutiveNegative(actualsDescending, field, maxCheck) {
  let count = 0;
  for (const a of actualsDescending) {
    if (a[field] < 0) count++;
    else break;
    if (count >= maxCheck) break;
  }
  return count;
}

// ============================================================
// recommendationEngine.js
//
// Branches on root_cause.label FIRST, not on band/direction alone.
// This is what prevents recommending "order more" when the real
// problem is a stuck PO already sitting in the pipeline.
// ============================================================

// Root causes that map directly to a fixed action, bypassing the
// reorder formula entirely -- ordering more doesn't fix these.
const ROOT_CAUSE_TO_FORCED_ACTION = {
  po_conversion_failure: "escalate_po",
  pipeline_bottleneck: "escalate_pipeline",
  external_demand_shock: "hold_for_review",
  undetermined: "hold_for_review",
};

// TODO: replace with real per-product costs if available (e.g. from Series/MRP data).
// These are placeholder defaults -- adjust to your actual business economics.
const UNIT_STOCKOUT_COST = 10; // Cu
const UNIT_HOLDING_COST = 2;   // Co

function buildRecommendation({ rootCause, direction, demandStats, safetyStockDays, projectedDOH, severity, trajectoryPoint, demandPoint, supplyPoint }) {
  const forcedAction = ROOT_CAUSE_TO_FORCED_ACTION[rootCause.label];
  if (forcedAction) {
    return {
      action_type: forcedAction,
      quantity: null,
      justification: justificationFor(forcedAction, rootCause),
      confidence: rootCause.confidence,
    };
  }

  if (direction === "understocking") {
    // demand_spike / supply_shortfall / chronic_undersupply all fall through here
    const { quantity, math_breakdown } = calculateReorderQuantity({ demandStats, safetyStockDays, projectedDOH, severity, trajectoryPoint, demandPoint, supplyPoint });

    let targetBound = "expected forecast";
    if (severity === "critical") targetBound = "best-case bound";
    else if (severity === "soft") targetBound = "worst-case bound";

    return {
      action_type: "reorder",
      quantity,
      math_breakdown,
      justification: `Root cause is ${rootCause.label} -- reordering ${quantity} units closes the projected gap for the ${targetBound}.`,
      confidence: rootCause.confidence,
    };
  }

  // overstocking with no forced action (e.g. demand_drop) -- transfer-partner
  // lookup is a separate async step (queries other series in the region),
  // left to the caller to attach; default to hold_for_review here.
  return {
    action_type: "hold_for_review",
    quantity: null,
    justification: "Overstock projected -- check for a same-region transfer opportunity before holding.",
    confidence: rootCause.confidence,
  };
}

function calculateReorderQuantity({ demandStats, safetyStockDays, projectedDOH, severity, trajectoryPoint, demandPoint, supplyPoint }) {
  const zeroRes = { quantity: 0, math_breakdown: null };
  if (!demandStats || !safetyStockDays) return zeroRes;

  let boundDemand = demandStats.mean;
  if (demandPoint) {
    if (severity === "critical") boundDemand = demandPoint.upper;
    else if (severity === "firm") boundDemand = demandPoint.point;
    else if (severity === "soft") boundDemand = demandPoint.lower;
  }

  // Convert weekly demand to daily demand
  const dailyDemand = boundDemand / 7;

  // The gap we need to close in days
  const gapDays = Math.max(0, safetyStockDays - projectedDOH);
  const rawQuantity = gapDays * dailyDemand;
  const quantity = Math.max(0, Math.round(rawQuantity));

  const projectedInventory = projectedDOH * dailyDemand;

  return {
    quantity,
    math_breakdown: {
      gap_days: gapDays,
      daily_demand: dailyDemand,
      weekly_demand: boundDemand,
      projected_inventory: projectedInventory,
      projected_doh: projectedDOH,
      safety_stock: safetyStockDays
    }
  };
}

// Acklam's rational approximation of the inverse normal CDF (~1e-9 accuracy).
// Avoids pulling in a stats library for one function.
function inverseNormalCDF(p) {
  if (p <= 0 || p >= 1) return 0;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const pLow = 0.02425;
  let q, r;
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pLow) {
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
}

function justificationFor(action, rootCause) {
  switch (action) {
    case "escalate_po":
      return `Root cause is a stuck purchase order (${rootCause.evidence.value} unconfirmed orders) -- escalate the existing order, don't place a new one.`;
    case "escalate_pipeline":
      return "Root cause is a pipeline bottleneck -- expedite the orders already stuck in Packed/Ready.";
    case "hold_for_review":
      return rootCause.label === "external_demand_shock"
        ? "Demand statistics just broke region-wide -- the standard reorder formula assumes stable conditions. Route to a human before ordering."
        : "Cause is undetermined -- flagged for manual review rather than an automated action.";
    default:
      return "";
  }
}


module.exports = { detectAlertsFromTrajectory, analyzeRootCause, buildRecommendation, calculateReorderQuantity, rollingStats };