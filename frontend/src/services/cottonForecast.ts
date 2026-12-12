import agmarknetReportCorrections from './agmarknetReportCorrections.json';

const DAY_MS = 86_400_000;
const MODEL_URL = `${import.meta.env.BASE_URL}models/cotton/cotton_daily_forecast_model.json`;
const DATA_URL = `${import.meta.env.BASE_URL}models/cotton/daily_market_prices.csv`;
const RECENT_URL = `${import.meta.env.BASE_URL}models/cotton/recent_market_prices.json`;
const LIVE_URL = 'https://api.dharun.dev/v1/mandi?commodity=Cotton&state=Maharashtra&limit=1000';
export const RECENT_COTTON_SOURCE = 'https://api.dharun.dev/docs/mandi';
export const OFFICIAL_COTTON_SOURCE = 'https://agmarknet.gov.in/';
export const COTTON_REFRESH_MS = 30 * 60_000;
export const MAX_COTTON_DATA_AGE = 30;
const SELECTION_KEY = 'shetkarihit.cotton-series';

type PriceSource = 'archive' | 'recent' | 'official';

const priceSources: Record<PriceSource, { label: string; url?: string }> = {
  archive: { label: 'ShetkariHit archive' },
  recent: { label: 'AGMARKNET via India API', url: RECENT_COTTON_SOURCE },
  official: { label: 'AGMARKNET official report', url: OFFICIAL_COTTON_SOURCE },
};

export function cottonPriceSource(source: PriceSource) {
  return priceSources[source];
}

export interface CottonSeries {
  district: string;
  market: string;
  variety: string;
  latestDate: string;
  observations: number;
  latestPrice: number;
  latestSource: PriceSource;
  archiveDate: string | null;
}

export interface CottonPrediction {
  horizon_days: number;
  target_date: string;
  predicted_price: number;
  range_80_low: number;
  range_80_high: number;
  latest_price: number;
  latest_price_date: string;
  data_age_days: number;
  input_status: 'current' | 'stale_fallback';
  confidence: 'normal' | 'reduced' | 'low';
  validation_mape: number | null;
  anchor_only: boolean;
  warning: string | null;
}

interface PriceRecord {
  date: string;
  dateMs: number;
  district: string;
  market: string;
  variety: string;
  arrivals_tonnes: number;
  modal_price: number;
  actual_rain_mm: number;
  source: PriceSource;
}

interface RidgeModel {
  means: number[];
  scales: number[];
  coefficients: number[];
}

interface Stats {
  overall: number;
  market: Record<string, number>;
  district: Record<string, number>;
  variety: Record<string, number>;
  month: Record<string, number>;
}

interface Drift {
  overall: { mean: number; median: number };
  month: Record<string, { mean: number; median: number }>;
}

interface HorizonModel {
  horizon_days: number;
  prediction_strategy: string;
  blend: number;
  interval_80_pct: number;
  validation: { model: { mape: number } };
  model: RidgeModel;
  drift: Drift;
  entity_stats: Stats;
}

interface ModelBundle {
  trained_at: string;
  trained_through: string;
  models: HorizonModel[];
}

interface Runtime {
  model: ModelBundle;
  groups: Map<string, PriceRecord[]>;
  marketGroups: Map<string, PriceRecord[]>;
  series: CottonSeries[];
}

type ForecastBasis = Pick<PriceRecord, 'date' | 'source' | 'modal_price'>;
type ForecastView =
  | { status: 'ready'; basis: ForecastBasis; predictions: CottonPrediction[] }
  | { status: 'stale'; basis: ForecastBasis }
  | { status: 'insufficient' };

let runtimePromise: Promise<Runtime> | null = null;
let nextRefresh = 0;

export function loadCottonRuntime(): Promise<Runtime> {
  if (!runtimePromise || Date.now() >= nextRefresh) {
    nextRefresh = Date.now() + COTTON_REFRESH_MS;
    runtimePromise = loadRuntime().catch((error: unknown) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

async function loadRuntime(): Promise<Runtime> {
  const [modelResponse, dataResponse, snapshot, live] = await Promise.all([
    fetch(MODEL_URL), fetch(DATA_URL), readRecentReports(RECENT_URL, 'records'), readRecentReports(LIVE_URL, 'data'),
  ]);
  if (!modelResponse.ok || !dataResponse.ok) throw new Error('Cotton prediction files could not be loaded.');
  const model = await modelResponse.json() as ModelBundle;
  const records = parseCsv(await dataResponse.text()).filter((row) => row.verified === '1').map((row) => ({
    date: row.date,
    dateMs: parseDate(row.date).getTime(),
    district: normalizeDistrict(row.district),
    market: normalizeText(row.market),
    variety: normalizeText(row.variety),
    arrivals_tonnes: number(row.arrivals_tonnes, 0),
    modal_price: number(row.modal_price),
    actual_rain_mm: number(row.actual_rain_mm, 0),
    source: 'archive' as const,
  })).filter((row) => Number.isFinite(row.dateMs) && row.modal_price > 0);
  if (!records.length || !Array.isArray(model.models) || !model.models.length) {
    throw new Error('Cotton prediction files contain no usable data.');
  }
  // The official report can fill gaps in the mirror's dated feeds.
  const official = parseRecentReports(agmarknetReportCorrections, 'official');
  const feeds = [snapshot, live, official];
  const groups = groupSeries(mergeReports(records, feeds));
  const marketGroups = groupSeries(mergeReports(records, feeds, false));
  const series = [...groups.values()].map((rows) => {
    const latest = rows[rows.length - 1];
    const archived = rows.filter((row) => row.source === 'archive');
    return {
      district: latest.district, market: latest.market, variety: latest.variety,
      latestDate: latest.date, observations: rows.length, latestPrice: latest.modal_price,
      latestSource: latest.source, archiveDate: archived.length > 1 ? archived[archived.length - 1].date : null,
    };
  }).sort((a, b) => b.latestDate.localeCompare(a.latestDate) || a.market.localeCompare(b.market));
  return { model, groups, marketGroups, series };
}

async function readRecentReports(url: string, key: 'records' | 'data'): Promise<PriceRecord[]> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return [];
    const payload = await response.json();
    return parseRecentReports(Array.isArray(payload?.[key]) ? payload[key] : [], 'recent');
  } catch {
    return [];
  }
}

function parseRecentReports(rows: unknown[], source: 'recent' | 'official'): PriceRecord[] {
  const today = marketDate();
  return rows.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const row = value as Record<string, unknown>;
    if (row.state !== 'Maharashtra' || row.commodity !== 'Cotton'
      || typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date > today
      || typeof row.district !== 'string' || typeof row.market !== 'string' || typeof row.variety !== 'string'
      || typeof row.min_price !== 'number' || typeof row.modal_price !== 'number' || typeof row.max_price !== 'number'
      || ![row.min_price, row.modal_price, row.max_price].every(Number.isFinite)
      || !(row.min_price > 0 && row.min_price <= row.modal_price && row.modal_price <= row.max_price)) return [];
    const date = parseDate(row.date);
    if (!Number.isFinite(date.getTime()) || isoDate(date) !== row.date) return [];
    const district = normalizeDistrict(row.district);
    const market = normalizeText(row.market);
    const variety = normalizeText(row.variety);
    if (!district || !market || !variety) return [];
    return [{
      date: row.date, dateMs: date.getTime(), district, market, variety, modal_price: row.modal_price,
      arrivals_tonnes: NaN, actual_rain_mm: NaN, source,
    }];
  });
}

function mergeReports(archive: PriceRecord[], feeds: PriceRecord[][], includeArchive = true): PriceRecord[] {
  const marketKey = (row: PriceRecord) => seriesKey(row).toLowerCase();
  const dayKey = (row: PriceRecord) => marketKey(row) + '\u001f' + row.date;
  const names = new Map(archive.map((row) => [marketKey(row), row]));
  const merged = new Map<string, PriceRecord>(includeArchive ? archive.map((row) => [dayKey(row), row]) : []);
  for (const feed of feeds) {
    const reports = new Map<string, PriceRecord | null>();
    for (const row of feed) {
      const key = dayKey(row);
      const prior = reports.get(key);
      // No traded-volume weights are available for combining different grade prices.
      reports.set(key, prior === undefined || prior?.modal_price === row.modal_price ? row : null);
    }
    for (const [key, row] of reports) {
      if (merged.get(key)?.source === 'archive') continue;
      if (!row) { merged.delete(key); continue; }
      const name = names.get(marketKey(row)) ?? row;
      names.set(marketKey(row), name);
      merged.set(key, { ...row, district: name.district, market: name.market, variety: name.variety });
    }
  }
  return [...merged.values()];
}

export async function cottonCatalog(): Promise<{ series: CottonSeries[]; trainedThrough: string }> {
  const runtime = await loadCottonRuntime();
  return { series: runtime.series, trainedThrough: runtime.model.trained_through };
}

export function rankDailyCottonPrices(series: CottonSeries[], today = marketDate()) {
  const eligible = series.filter(({ latestDate, latestPrice }) =>
    latestDate <= today && Number.isFinite(latestPrice) && latestPrice > 0);
  const date = eligible.reduce((latest, row) => row.latestDate > latest ? row.latestDate : latest, '');
  const rows = eligible.filter((row) => row.latestDate === date)
    .sort((a, b) => a.latestPrice - b.latestPrice || cottonSeriesId(a).localeCompare(cottonSeriesId(b)));
  if (!rows.length) return null;

  // Keep the middle card tied to a real mandi quote, including on even-sized days.
  return {
    date,
    count: rows.length,
    highest: rows[rows.length - 1],
    middle: rows[Math.floor((rows.length - 1) / 2)],
    lowest: rows[0],
  };
}

export async function cottonPriceHistory(seriesIds: string[], since: string, until = marketDate()) {
  const { groups } = await loadCottonRuntime();
  return seriesIds.map((id) => (groups.get(id) ?? []).filter(({ date }) => date >= since && date <= until)
    .map(({ date, modal_price, source }) => ({ date, price: modal_price, source })));
}

export async function fetchCottonReportHistory(market: CottonSeries, from: string, to: string, signal: AbortSignal) {
  const today = Date.parse(`${marketDate()}T00:00:00Z`);
  const first = Math.max(parseDate(from).getTime(), today - 29 * DAY_MS);
  const last = Math.min(parseDate(to).getTime(), today);
  const dates = Array.from({ length: Math.max(0, (last - first) / DAY_MS + 1) },
    (_, index) => isoDate(new Date(first + index * DAY_MS)));
  const selected = cottonSeriesId(market).toLowerCase();

  const [{ groups }, ...fresh] = await Promise.all([
    loadCottonRuntime(),
    ...dates.map(async (date) => {
      const url = new URL(LIVE_URL);
      url.searchParams.set('date', date);
      url.searchParams.set('market', market.market);
      try {
        const response = await fetch(url.href, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
        if (!response.ok) return null;
        const { data, meta } = await response.json();
        if (!Array.isArray(data) || data.length >= 1000 || meta?.total > data.length
          || data.some((row) => row?.date !== date)) return null;
        return parseRecentReports(data, 'recent').filter((row) => seriesKey(row).toLowerCase() === selected);
      } catch {
        return null;
      }
    }),
  ]);
  signal.throwIfAborted();
  const stored = (groups.get(cottonSeriesId(market)) ?? []).filter((row) => row.date >= from && row.date <= to);
  const live = fresh.flatMap((rows) => rows ?? []);
  return {
    reports: mergeReports([], [
      stored.filter((row) => row.source === 'recent'), live, stored.filter((row) => row.source === 'official'),
    ]).sort((a, b) => a.dateMs - b.dateMs).map(({ date, modal_price, source }) => ({ date, price: modal_price, source })),
    partial: fresh.some((rows) => rows === null),
  };
}

export function cottonHistoryCsv(markets: CottonSeries[], history: Awaited<ReturnType<typeof cottonPriceHistory>>): string {
  const records = markets.flatMap((market, index) => (history[index] ?? []).map((quote) =>
    [quote.date, market.district, market.market, market.variety, quote.price,
      cottonPriceSource(quote.source).label]));
  return [
    ['date', 'district', 'market', 'variety', 'modal_price_inr_per_quintal', 'source'],
    ...records,
  ].map((record) => record.map((value) => {
    const string = String(value);
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(string) ? "'" + string : string;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
}

export async function predictCotton(
  selection: Pick<CottonSeries, 'district' | 'market' | 'variety'>,
  asOf = marketDate(),
): Promise<CottonPrediction[]> {
  const runtime = await loadCottonRuntime();
  return calculatePredictions(runtime.model, runtime.groups.get(seriesKey(selection)) ?? [], asOf);
}

export async function compareCottonForecasts(selection: CottonSeries, today = marketDate()) {
  const runtime = await loadCottonRuntime();
  const key = seriesKey(selection);
  const archiveRows = (runtime.groups.get(key) ?? []).filter((row) => row.source === 'archive' && row.date <= today);
  const marketRows = (runtime.marketGroups.get(key) ?? []).filter((row) => row.date <= today);
  const archiveBasis = archiveRows[archiveRows.length - 1];
  const marketBasis = marketRows[marketRows.length - 1];
  const archive: ForecastView = archiveRows.length > 1
    ? { status: 'ready', basis: archiveBasis, predictions: calculatePredictions(runtime.model, archiveRows, archiveBasis.date) }
    : { status: 'insufficient' };

  let market: ForecastView = { status: 'insufficient' };
  if (marketBasis) {
    const age = daysBetween(new Date(marketBasis.dateMs), parseDate(today));
    // Use archive history only to satisfy the minimum observation requirement for a new API report.
    const earlierArchive = archiveRows.filter((row) => row.date < marketRows[0].date);
    const history = marketRows.length > 1 ? marketRows : [...earlierArchive, ...marketRows];
    if (age > MAX_COTTON_DATA_AGE) market = { status: 'stale', basis: marketBasis };
    else if (history.length > 1) {
      market = { status: 'ready', basis: marketBasis, predictions: calculatePredictions(runtime.model, history, today) };
    }
  }
  return { archive, market };
}

function calculatePredictions(model: ModelBundle, rows: PriceRecord[], asOf: string): CottonPrediction[] {
  if (rows.length < 2) throw new Error('This market and variety do not have enough verified observations.');

  const asOfMs = parseDate(asOf).getTime();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !Number.isFinite(asOfMs) || isoDate(new Date(asOfMs)) !== asOf) {
    throw new Error('Choose a valid forecast date.');
  }
  let index = rows.length - 1;
  while (index >= 0 && rows[index].dateMs > asOfMs) index -= 1;
  if (index < 1) throw new Error('There is not enough history for the selected date.');
  const current = rows[index];
  const ageDays = daysBetween(new Date(current.dateMs), new Date(asOfMs));
  if (ageDays > MAX_COTTON_DATA_AGE) {
    throw new Error(`The latest verified price for this market is ${ageDays} days old. Choose a market with newer data.`);
  }

  return model.models.map((h) => {
    const month = new Date(current.dateMs).getUTCMonth() + 1;
    let point = current.modal_price;
    const anchorOnly = h.prediction_strategy === 'ridge_blend' && current.source !== 'archive';
    if (h.prediction_strategy === 'ridge_blend') {
      if (!anchorOnly) {
        const archived = rows.slice(0, index + 1).filter((row) => row.source === 'archive');
        const x = featureVector(archived, archived.length - 1, h.entity_stats);
        const modelPrice = current.modal_price * Math.exp(predictReturn(h.model, x));
        point = current.modal_price * (1 - h.blend) + modelPrice * h.blend;
      }
    } else if (h.prediction_strategy !== 'persistence') {
      const monthly = h.drift.month[String(month)] ?? h.drift.overall;
      const drift = h.prediction_strategy === 'global_mean' ? h.drift.overall.mean
        : h.prediction_strategy === 'global_median' ? h.drift.overall.median
        : h.prediction_strategy === 'seasonal_mean' ? monthly.mean : monthly.median;
      point = current.modal_price * Math.exp(drift);
    }
    const effectiveHorizon = h.horizon_days + ageDays;
    if (effectiveHorizon !== h.horizon_days && point > 0) {
      const growth = Math.log(point / current.modal_price);
      point = current.modal_price * Math.exp(growth * effectiveHorizon / h.horizon_days);
    }
    const uncertainty = Math.min(0.35,
      h.interval_80_pct * Math.sqrt(effectiveHorizon / h.horizon_days) + ageDays * 0.0025);
    return {
      horizon_days: h.horizon_days,
      target_date: isoDate(new Date(asOfMs + h.horizon_days * DAY_MS)),
      predicted_price: round(point),
      range_80_low: round(point * (1 - uncertainty)),
      range_80_high: round(point * (1 + uncertainty)),
      latest_price: current.modal_price,
      latest_price_date: current.date,
      data_age_days: ageDays,
      input_status: ageDays === 0 ? 'current' : 'stale_fallback',
      confidence: ageDays === 0 && !anchorOnly ? 'normal' : ageDays <= 3 ? 'reduced' : 'low',
      validation_mape: anchorOnly ? null : h.validation.model.mape,
      anchor_only: anchorOnly,
      warning: ageDays === 0 ? null : `Prediction uses the latest verified price from ${current.date}.`,
    };
  });
}

function featureVector(rows: PriceRecord[], index: number, stats: Stats): number[] {
  const current = rows[index];
  const price = current.modal_price;
  const previous = rows[Math.max(0, index - 1)];
  const windows = [7, 30, 90].map((days) => withinDays(rows, index, days));
  const means = windows.map((window) => mean(window.map((row) => row.modal_price)) || price);
  const vols = windows.map((window) => std(window.map((row) => Math.log(row.modal_price))) || 0);
  const arrivals30 = mean(windows[1].map((row) => row.arrivals_tonnes)) || Math.max(current.arrivals_tonnes, 1);
  const date = new Date(current.dateMs);
  const day = Math.floor((current.dateMs - Date.UTC(date.getUTCFullYear(), 0, 0)) / DAY_MS);
  const month = date.getUTCMonth() + 1;
  const safeReturn = (old: number) => Math.log(price / Math.max(old, 1));
  return [
    safeReturn(previous.modal_price), safeReturn(priceAtOrBefore(rows, index, 7)),
    safeReturn(priceAtOrBefore(rows, index, 30)), safeReturn(priceAtOrBefore(rows, index, 90)),
    Math.log(price / means[0]), Math.log(price / means[1]), Math.log(price / means[2]),
    vols[0], vols[1], vols[2], Math.log1p(current.arrivals_tonnes),
    Math.log((current.arrivals_tonnes + 1) / (arrivals30 + 1)),
    Math.min(daysBetween(new Date(previous.dateMs), new Date(current.dateMs)), 30),
    Math.log1p(Math.max(current.actual_rain_mm, 0)),
    Math.sin(2 * Math.PI * day / 365.25), Math.cos(2 * Math.PI * day / 365.25),
    Math.sin(2 * Math.PI * month / 12), Math.cos(2 * Math.PI * month / 12),
    Math.log((stats.market[current.market] || stats.overall) / stats.overall),
    Math.log((stats.district[current.district] || stats.overall) / stats.overall),
    Math.log((stats.variety[current.variety] || stats.overall) / stats.overall),
    Math.log((stats.month[String(month)] || stats.overall) / stats.overall),
  ];
}

function predictReturn(model: RidgeModel, x: number[]): number {
  let value = model.coefficients[0];
  for (let i = 0; i < x.length; i += 1) {
    value += model.coefficients[i + 1] * ((x[i] - model.means[i]) / model.scales[i]);
  }
  return Math.max(-0.7, Math.min(0.7, value));
}

function withinDays(rows: PriceRecord[], index: number, days: number): PriceRecord[] {
  const cutoff = rows[index].dateMs - days * DAY_MS;
  const values: PriceRecord[] = [];
  for (let i = index; i >= 0 && rows[i].dateMs >= cutoff; i -= 1) values.push(rows[i]);
  return values;
}

function priceAtOrBefore(rows: PriceRecord[], index: number, daysAgo: number): number {
  const target = rows[index].dateMs - daysAgo * DAY_MS;
  for (let i = index; i >= 0; i -= 1) if (rows[i].dateMs <= target) return rows[i].modal_price;
  return rows[0].modal_price;
}

function groupSeries(records: PriceRecord[]): Map<string, PriceRecord[]> {
  const groups = new Map<string, PriceRecord[]>();
  records.forEach((record) => {
    const key = seriesKey(record);
    const rows = groups.get(key) ?? [];
    rows.push(record);
    groups.set(key, rows);
  });
  groups.forEach((rows) => rows.sort((a, b) => a.dateMs - b.dateMs));
  return groups;
}

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i += 1; } else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(field); field = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); if (row.some(Boolean)) rows.push(row); row = []; field = '';
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const headers = rows.shift() ?? [];
  return rows.map((values) => Object.fromEntries(headers.map((header, i) => [header, values[i] ?? ''])));
}

function seriesKey(value: Pick<PriceRecord, 'district' | 'market' | 'variety'>): string {
  return `${normalizeDistrict(value.district)}\u001f${normalizeText(value.market)}\u001f${normalizeText(value.variety)}`;
}
function normalizeDistrict(value: string): string { return normalizeText(value).replace(/^Ahmednagar$/i, 'Ahilyanagar').replace(/^Aurangabad$/i, 'Chhatrapati Sambhajinagar'); }
function normalizeText(value: string): string { return String(value || '').trim().replace(/\s+/g, ' '); }
function number(value: string, fallback = Number.NaN): number { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : fallback; }
function parseDate(value: string): Date { return new Date(`${value}T00:00:00Z`); }
function isoDate(value: Date): string { return value.toISOString().slice(0, 10); }
export function marketDate(value = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function isCurrentSeries(series: CottonSeries, today = marketDate()): boolean {
  const age = daysBetween(parseDate(series.latestDate), parseDate(today));
  return series.observations > 1 && age >= 0 && age <= MAX_COTTON_DATA_AGE;
}
export function cottonSeriesId(item: CottonSeries): string { return seriesKey(item); }
export function selectCottonSeries(series: CottonSeries[], district?: string | null): CottonSeries | undefined {
  let stored: CottonSeries | null = null;
  try { stored = JSON.parse(localStorage.getItem(SELECTION_KEY) ?? 'null') as CottonSeries | null; } catch { /* Optional preference. */ }
  const exact = stored && series.find((item) => seriesKey(item) === seriesKey(stored));
  const today = marketDate();
  const current = series.filter((item) => isCurrentSeries(item, today));
  const local = (item: CottonSeries) => item.district.toLowerCase() === normalizeDistrict(district ?? '').toLowerCase();
  return (exact && isCurrentSeries(exact, today) ? exact : undefined)
    ?? current.find((item) => item.district === exact?.district)
    ?? current.find(local) ?? current[0] ?? exact ?? series.find(local) ?? series[0];
}
export function storeCottonSeries(item: CottonSeries): void {
  try { localStorage.setItem(SELECTION_KEY, JSON.stringify(item)); } catch { /* Optional preference. */ }
}
function daysBetween(a: Date, b: Date): number { return Math.round((b.getTime() - a.getTime()) / DAY_MS); }
function mean(values: number[]): number { return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : Number.NaN; }
function std(values: number[]): number { const avg = mean(values); return values.length > 1 ? Math.sqrt(mean(values.map((value) => (value - avg) ** 2))) : 0; }
function round(value: number): number { return Math.round(value * 100) / 100; }

