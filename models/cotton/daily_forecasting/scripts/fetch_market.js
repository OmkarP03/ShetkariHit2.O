"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

async function main() {
  const checkOnly = process.argv.includes("--check");
  const key = process.env.AGMARKNET_API_KEY?.trim();
  if (!key) throw new Error("Set AGMARKNET_API_KEY to your data.gov.in API key to fetch mandi reports.");

  const endpoint = new URL("https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070");
  endpoint.search = new URLSearchParams({
    "api-key": key, format: "json", "filters[state]": "Maharashtra", "filters[commodity]": "Cotton",
    limit: checkOnly ? "1" : "100",
  }).toString();

  // An upstream network error can include the request URL, so replace it
  // before printing diagnostics. The data.gov.in key is never written to disk.
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(15000) })
    .catch(() => { throw new Error("The data.gov.in market API could not be reached."); });
  if (response.status === 401 || response.status === 403) {
    const body = await response.json().catch(() => null);
    const messages = [body?.error, body?.message, body?.error?.message];
    const keyRejected = messages.some(message => typeof message === "string"
      && /key.{0,20}(not authori[sz]ed|invalid|expired|disabled)|(?:invalid|expired|disabled).{0,15}key/i.test(message));
    const help = keyRejected
      ? "data.gov.in says the API key is invalid, expired or unauthorized. Copy your personal key from My Account and retry."
      : "The provider refused access. Check your personal key in My Account and whether the official mandi API page is accessible from your network.";
    throw new Error(`AGMARKNET HTTP ${response.status}. ${help}`);
  }
  if (!response.ok) throw new Error(`The data.gov.in market API responded with HTTP ${response.status}.`);
  const payload = await response.json().catch(() => { throw new Error("The market API returned invalid JSON."); });
  if (!Array.isArray(payload.records)) throw new Error("No records field was returned by the market API.");
  if (checkOnly) {
    console.log(JSON.stringify({ status: "access_ok", records: payload.records.length }));
    return;
  }
  if (!payload.records.length) {
    console.log(JSON.stringify({ status: "empty", records: 0 }));
    return;
  }
  const fetchedAt = new Date().toISOString();
  const target = path.resolve(__dirname, "../data/pending");
  fs.mkdirSync(target, { recursive: true });
  const filename = `agmarknet-${fetchedAt.slice(0, 10)}-${randomUUID()}.json`;
  fs.writeFileSync(path.join(target, filename), JSON.stringify({
    status: "pending_review", fetched_at: fetchedAt, source: "data.gov.in / AGMARKNET",
    records: payload.records,
  }, null, 2), { flag: "wx" });
  console.log(JSON.stringify({ status: "pending_review", file: `data/pending/${filename}`, records: payload.records.length }));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
