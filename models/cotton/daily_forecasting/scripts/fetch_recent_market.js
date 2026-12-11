"use strict";
const { randomUUID } = require("node:crypto");
const { writeFile, rename, rm } = require("node:fs/promises");
const path = require("node:path");

const endpoint = "https://api.dharun.dev/v1/mandi";
const marketDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });
const dayMs = 86_400_000;

async function fetchDay(date) {
  const params = new URLSearchParams({ commodity: "Cotton", state: "Maharashtra", limit: "1000", date });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(`${endpoint}?${params}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { data, meta } = await response.json();
      if (!Array.isArray(data) || data.length >= 1000 || meta?.total > data.length
        || data.some(row => row?.date !== date || row?.state !== "Maharashtra" || row?.commodity !== "Cotton")) {
        throw new Error("unexpected, truncated or incorrectly dated response");
      }
      return data;
    } catch (error) {
      if (attempt === 2) throw new Error(`${date}: ${error.message}`);
      await new Promise(resolve => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
}

async function main() {
  const through = marketDate.format(new Date());
  const end = Date.parse(`${through}T00:00:00Z`);
  const days = Array.from({ length: 30 }, (_, index) => new Date(end - (29 - index) * dayMs).toISOString().slice(0, 10));
  const records = [];
  let reportingDays = 0;
  for (let start = 0; start < days.length; start += 4) {
    const batch = await Promise.all(days.slice(start, start + 4).map(fetchDay));
    for (const rows of batch) {
      if (rows.length) reportingDays += 1;
      records.push(...rows);
    }
  }
  if (!records.length) throw new Error("No cotton observations were returned. The previous snapshot is still available.");
  const output = path.resolve(__dirname, "../../../../frontend/public/models/cotton/recent_market_prices.json");
  const temp = output + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, JSON.stringify({ fetched_at: new Date().toISOString(), from: days[0], through, records }) + "\n", { flag: "wx" });
    await rename(temp, output);
  } finally {
    await rm(temp, { force: true });
  }
  console.log(JSON.stringify({
    from: days[0], through, reportingDays, rows: records.length,
  }, null, 2));
}

main().catch(error => {
  console.error(`Cotton snapshot could not be updated. ${error.message}`);
  process.exitCode = 1;
});
