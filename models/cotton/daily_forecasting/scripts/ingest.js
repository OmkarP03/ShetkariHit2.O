"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { parseCsv, writeCsv, prepareSourceRows } = require("../src/core");

const q = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i];
  if (!/^--[a-z-]+$/.test(name) || process.argv[i + 1] == null) throw new Error("Use --option value pairs.");
  q[name.slice(2).replace(/-/g, "_")] = process.argv[i + 1];
}
for (const field of ["date", "district", "market", "variety", "min_price", "max_price", "modal_price"]) {
  if (!q[field]) throw new Error(`Missing --${field.replace(/_/g, "-")}`);
}
const base = path.resolve(__dirname, "../data");
const { accepted, rejected } = prepareSourceRows([{ ...q, source: q.source || "farmer_submission" }]);
if (rejected.length) throw new Error(rejected[0].reason);
const [record] = accepted;

if (q.verified !== "true") {
  const pending = path.join(base, "pending");
  fs.mkdirSync(pending, { recursive: true });
  fs.appendFileSync(path.join(pending, "submissions.jsonl"), JSON.stringify({ ...record, verified: "0" }) + "\n");
  console.log(JSON.stringify({ status: "pending_review" }));
} else {
  if (!q.source?.trim() || q.source.trim() === "farmer_submission") {
    throw new Error("Supply the reviewed market report or other approved source with --source.");
  }
  const file = path.join(base, "daily_market_prices.csv");
  const lockFile = file + ".lock";
  const lock = fs.openSync(lockFile, "wx");
  try {
    const existing = parseCsv(fs.readFileSync(file, "utf8"));
    if (existing.some(row => row.date === record.date && row.district === record.district
      && row.market === record.market && row.variety === record.variety)) {
      throw new Error("This date, market and variety already has a verified record.");
    }
    existing.push(record);
    existing.sort((a, b) => a.date.localeCompare(b.date) || a.district.localeCompare(b.district)
      || a.market.localeCompare(b.market) || a.variety.localeCompare(b.variety));
    const temporary = file + ".tmp";
    try {
      writeCsv(temporary, existing, ["date", "district", "market", "variety", "arrivals_tonnes", "min_price",
        "max_price", "modal_price", "actual_rain_mm", "source", "verified"]);
      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
    console.log(JSON.stringify({ status: "verified", record }, null, 2));
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(lockFile);
  }
}
