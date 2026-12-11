"use strict";
const path = require("node:path");
const { auditHorizon, isoDate, loadPrepared } = require("../src/core");

const records = loadPrepared(path.resolve(__dirname, "../data/daily_market_prices.csv"));
const lastDay = Math.max(...records.map(row => row.dateMs));
const holdoutStart = lastDay - 120 * 86_400_000;
console.log(JSON.stringify({
  holdout_start: isoDate(new Date(holdoutStart)),
  holdout_end: isoDate(new Date(lastDay)),
  horizons: [1, 7, 30].map(horizon => auditHorizon(records, horizon, holdoutStart)),
}, null, 2));
