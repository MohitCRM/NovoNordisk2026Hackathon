// const { Series, Alert } = require("../models");

// // GET /countries/:country/triage
// // Returns the summary cards and the list of medicines for the Triage table
// const getCountryTriage = async (req, res) => {
//   try {
//     const { country } = req.params;

//     // 1. Fetch all series for this country
//     const seriesList = await Series.find({ country }).lean();
//     if (!seriesList || seriesList.length === 0) {
//       return res.status(404).json({ success: false, message: "No medicines found for this country." });
//     }

//     const seriesIds = seriesList.map((s) => s.series_id);

//     // 2. Fetch active alerts for these series
//     // We only care about open/ongoing alerts to populate the table
//     const alerts = await Alert.find({
//       series_id: { $in: seriesIds },
//       status: { $in: ["new", "ongoing", "resolved"] }, // keeping resolved just in case frontend wants to show them like in the mockup
//     }).lean();

//     // Map alerts by series_id for quick lookup
//     const alertMap = {};
//     alerts.forEach((alert) => {
//       // If there are multiple alerts for a series, prioritize the most urgent (lowest weeks_until_breach)
//       if (!alertMap[alert.series_id] || alert.weeks_until_breach < alertMap[alert.series_id].weeks_until_breach) {
//         alertMap[alert.series_id] = alert;
//       }
//     });

//     // 3. Construct the response payload
//     let openAlertsCount = 0;
//     let soonestBreach = Infinity;

//     const medicines = seriesList.map((series) => {
//       const activeAlert = alertMap[series.series_id];

//       if (activeAlert && activeAlert.status !== "resolved") {
//         openAlertsCount++;
//         if (activeAlert.weeks_until_breach < soonestBreach) {
//           soonestBreach = activeAlert.weeks_until_breach;
//         }
//       }

//       // Default healthy state if no alert exists
//       return {
//         series_id: series.series_id,
//         medicine_name: series.product_name,
//         subtitle: `${series.brand} · ${series.mrp_method}`,
//         status: activeAlert ? activeAlert.band : "healthy", // e.g. "stockout_risk", "understock", "overstock"
//         breach_horizon: activeAlert ? activeAlert.weeks_until_breach : null,
//         trend: "down", // Mocked trend for MVP list view
//         alert_severity: activeAlert ? activeAlert.severity : null, // "critical", "firm", "soft"
//         alert_status: activeAlert ? activeAlert.status : null,
//         alert_source: activeAlert ? activeAlert.trigger_source : null,
//       };
//     });

//     // 4. Sort by most urgent breach horizon first
//     medicines.sort((a, b) => {
//       if (a.breach_horizon === null) return 1;
//       if (b.breach_horizon === null) return -1;
//       return a.breach_horizon - b.breach_horizon;
//     });

//     // 5. Final payload matching the frontend UI requirements
//     const response = {
//       summary: {
//         seriesInScope: seriesList.length,
//         openAlerts: openAlertsCount,
//         soonestBreach: soonestBreach === Infinity ? null : soonestBreach,
//         lastChecked: "Just now", // In a real app, calculate from Series.last_updated_at
//       },
//       medicines,
//     };

//     res.status(200).json({ success: true, data: response });
//   } catch (error) {
//     console.error(`Error fetching triage data for country ${req.params.country}:`, error);
//     res.status(500).json({ success: false, message: "Server Error" });
//   }
// };

// const getAllCountries = async (req,res) =>{
//   try {
//     const countries = await Series.distinct('country').lean();
//     res.status(200).json({ success: true, data: countries });
//   } catch (error) {
//     console.error("Error fetching countries:", error);
//     res.status(500).json({ success: false, message: "Server Error" });
//   }
// }
// module.exports = {
//   getCountryTriage,
//   getAllCountries
// };
