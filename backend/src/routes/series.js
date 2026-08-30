const express = require("express");
const router = express.Router();
const { getSeriesDetail } = require("../controllers/seriesController");

// Matches /series/:series_id/detail
router.get("/:series_id/detail", getSeriesDetail);

module.exports = router;
