import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  compareCottonForecasts, cottonCatalog, cottonHistoryCsv, cottonPriceHistory, cottonSeriesId, fetchCottonReportHistory,
  isCurrentSeries, marketDate, predictCotton, rankDailyCottonPrices, type CottonSeries,
} from './cottonForecast';
import { answerPrice } from './priceAdvisor';

const market = {
  district: 'Buldhana',
  market: 'Acf Agro Marketing, Malkapur, Dist Buldhana',
  variety: 'Other',
};
const nanded = { district: 'Nanded', market: 'Hadgaon(Tamsa)', variety: 'Other' };
const hingoli = { district: 'Hingoli', market: 'APMC Akhadabalapur', variety: 'Desi' };
const report = {
  ...nanded, state: 'Maharashtra', commodity: 'Cotton', grade: 'Local',
  date: '2026-12-10', min_price: 8800, modal_price: 9000, max_price: 9100,
};

describe('cotton forecast browser integration', () => {
  const datedRequests: URL[] = [];
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T13:00:00Z'));
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('https://api.dharun.dev/')) {
        const query = new URL(url);
        const date = query.searchParams.get('date');
        if (date) {
          datedRequests.push(query);
          if (date === '2026-12-09') return new Response(null, { status: 503 });
          if (date === '2026-12-08') return Response.json({ data: [] });
          return Response.json({ data: [
            { ...report, date, modal_price: 9075 },
            { ...report, ...hingoli, date, modal_price: 9050 },
            { ...report, date, variety: 'Different variety', modal_price: 9030 },
          ] });
        }
        return Response.json({ data: [
          report, { ...report, date: '2026-12-11', modal_price: 9050 },
          { ...report, ...hingoli, min_price: 9000, modal_price: 9280, max_price: 9500 },
        ] });
      }
      if (url.endsWith('/recent_market_prices.json')) {
        return Response.json({ records: [
          { ...report, date: '2026-12-10', modal_price: 8950 },
          { ...report, date: '2026-12-08' },
          { ...report, date: '2026-12-09', grade: 'Local' },
          { ...report, date: '2026-12-09', grade: 'FAQ', modal_price: 9050 },
          { ...report, date: '2026-12-07', modal_price: 9200 },
        ] });
      }
      const file = url.endsWith('.json') ? 'cotton_daily_forecast_model.json' : 'daily_market_prices.csv';
      const body = readFileSync(resolve('public/models/cotton', file), 'utf8');
      return new Response(body, { status: 200 });
    });
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('matches the verified model output for a known market series', async () => {
    const predictions = await predictCotton(market, '2026-10-21');

    expect(predictions).toHaveLength(3);
    expect(predictions.map((item) => item.horizon_days)).toEqual([1, 7, 30]);
    expect(predictions[0].predicted_price).toBe(7868.77);
    expect(predictions[1].predicted_price).toBe(7692);
    expect(predictions[2].predicted_price).toBe(7832.84);
    expect(predictions[0].input_status).toBe('stale_fallback');
    expect(predictions[0].data_age_days).toBe(19);
  });

  it('keeps the historical example available while blocking old inputs for a current estimate', async () => {
    const { series } = await cottonCatalog();
    const entry = series.find((item) => item.market === market.market)!;

    expect(isCurrentSeries(entry, '2026-11-01')).toBe(true);
    expect(isCurrentSeries(entry, '2026-11-02')).toBe(false);
    await expect(predictCotton(market, '2026-11-02')).rejects.toThrow('31 days old');
    const example = await predictCotton(market, entry.latestDate);
    expect(example[1]).toMatchObject({ horizon_days: 7, data_age_days: 0, latest_price: 7692 });
  });

  it('uses the Maharashtra market date and rejects invalid calendar dates', async () => {
    expect(marketDate(new Date('2026-10-02T19:00:00Z'))).toBe('2026-10-03');
    await expect(predictCotton(market, '2026-09-31')).rejects.toThrow('valid forecast date');
  });

  it('refreshes the exact Nanded series and falls back to the last price for missing one-day features', async () => {
    const { series } = await cottonCatalog();
    const item = series.find(({ market, variety }) => market === nanded.market && variety === nanded.variety);
    expect(item).toMatchObject({
      latestDate: '2026-12-10', latestPrice: 9000, latestSource: 'recent', archiveDate: '2026-03-12',
    });
    const [one, seven, thirty] = await predictCotton(nanded);
    expect(one).toMatchObject({ anchor_only: true, predicted_price: 9000, validation_mape: null });
    expect(seven).toMatchObject({ anchor_only: false, predicted_price: 9000, latest_price_date: '2026-12-10' });
    expect(thirty.predicted_price).toBeGreaterThan(0);
    expect((await predictCotton(nanded, '2026-12-09'))[0].latest_price_date).toBe('2026-12-08');
    expect((await predictCotton(nanded, '2026-03-12'))[0]).toMatchObject({ anchor_only: false, latest_price: 7900 });
  });

  it('uses separate market and verified dataset prices and target dates for the same mandi', async () => {
    const { series } = await cottonCatalog();
    const item = series.find(({ market, variety }) => market === nanded.market && variety === nanded.variety)!;
    const comparison = await compareCottonForecasts(item, '2026-12-10');
    expect(comparison.market).toMatchObject({
      status: 'ready', basis: { source: 'recent', date: '2026-12-10', modal_price: 9000 },
    });
    expect(comparison.archive).toMatchObject({
      status: 'ready', basis: { source: 'archive', date: '2026-03-12', modal_price: 7900 },
    });
    if (comparison.market.status !== 'ready' || comparison.archive.status !== 'ready') throw new Error('Missing estimates');
    expect(comparison.market.predictions[1]).toMatchObject({ horizon_days: 7, target_date: '2026-12-17', predicted_price: 9000 });
    expect(comparison.archive.predictions[1]).toMatchObject({ horizon_days: 7, target_date: '2026-03-19', predicted_price: 7900 });
  });

  it('keeps the dataset estimate separate when a market report is missing or stale', async () => {
    const { series } = await cottonCatalog();
    const archiveOnly = series.find((item) => item.market === market.market)!;
    const mixed = series.find((item) => item.market === nanded.market && item.variety === nanded.variety)!;
    await expect(compareCottonForecasts(archiveOnly, '2026-10-21')).resolves.toMatchObject({
      market: { status: 'insufficient' }, archive: { status: 'ready' },
    });
    await expect(compareCottonForecasts(mixed, '2027-01-10')).resolves.toMatchObject({
      market: { status: 'stale', basis: { source: 'recent', date: '2026-12-10' } }, archive: { status: 'ready' },
    });
  });

  it('uses dated observations in comparison history and leaves gaps for missing or conflicting reports', async () => {
    const { series } = await cottonCatalog();
    const item = series.find(({ market }) => market === nanded.market)!;
    const history = await cottonPriceHistory([cottonSeriesId(item), 'unavailable'], '2026-12-08', '2026-12-10');
    expect(history).toEqual([[
      { date: '2026-12-08', price: 9000, source: 'recent' },
      { date: '2026-12-10', price: 9000, source: 'recent' },
    ], []]);
    const csv = cottonHistoryCsv([{ ...item, market: '=1, "quoted"' }], history);
    expect(csv).toContain('"2026-12-10","Nanded","\'=1, ""quoted""","Other","9000","AGMARKNET via India API"');
    expect(csv.split('\r\n')).toHaveLength(3);
  });

  it('picks up the next reporting day when the catalog refreshes', async () => {
    const previous = rankDailyCottonPrices((await cottonCatalog()).series);
    expect(previous?.date).toBe('2026-12-10');

    vi.setSystemTime(new Date('2026-12-11T13:00:00Z'));
    const current = rankDailyCottonPrices((await cottonCatalog()).series);
    expect(current).toMatchObject({
      date: '2026-12-11', middle: { market: nanded.market, latestPrice: 9050 },
    });
  });

  it('uses the official Akhadabalapur quote and adds the missing prior day with source attribution', async () => {
    const { series } = await cottonCatalog();
    const entry = series.find((item) => item.market === hingoli.market && item.variety === hingoli.variety)!;
    expect(entry).toMatchObject({ latestDate: '2026-12-10', latestPrice: 9250, latestSource: 'official' });
    const history = await cottonPriceHistory([cottonSeriesId(entry)], '2026-12-09', '2026-12-10');
    expect(history).toEqual([[
      { date: '2026-12-09', price: 9450, source: 'official' },
      { date: '2026-12-10', price: 9250, source: 'official' },
    ]]);
    expect(cottonHistoryCsv([entry], history)).toContain('"9250","AGMARKNET official report"');
    expect((await predictCotton(hingoli))[0]).toMatchObject({ anchor_only: true, latest_price: 9250 });
  });

  it('fetches dated chart quotes for the exact series and falls back to saved reports on feed gaps', async () => {
    vi.setSystemTime(new Date('2026-12-11T13:00:00Z'));
    const { series } = await cottonCatalog();
    const selected = series.find((item) => item.market === nanded.market && item.variety === nanded.variety)!;
    const signal = new AbortController().signal;
    const chart = await fetchCottonReportHistory(selected, '2026-12-08', '2026-12-11', signal);

    expect(datedRequests.map((url) => url.searchParams.get('date')))
      .toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
    expect(datedRequests.every((url) => url.searchParams.get('market') === selected.market)).toBe(true);
    expect(chart).toEqual({ partial: true, reports: [
      { date: '2026-12-08', price: 9000, source: 'recent' },
      { date: '2026-12-10', price: 9075, source: 'recent' },
      { date: '2026-12-11', price: 9075, source: 'recent' },
    ] });
    const archived = await fetchCottonReportHistory(selected, '2026-03-12', '2026-03-12', signal);
    expect(archived).toEqual({ partial: false, reports: [] });
  });

  it('answers the named market in Marathi and follows up with a forecast sourced from the same series', async () => {
    const quote = await answerPrice('आखाडा बाळापूर येथे कापसाचा भाव काय आहे?', 'mr');
    expect(quote.context).toMatchObject({ district: 'Hingoli', market: hingoli.market });
    expect(quote.text).toContain('AGMARKNET official report');
    const forecast = await answerPrice('७ दिवसांचा अंदाज', 'mr', undefined, quote.context);
    expect(forecast.context).toMatchObject({ market: hingoli.market, variety: 'Desi', horizon: 7 });
    expect(forecast.links?.[0]?.to).toMatch(/^\/prices\?/);
    expect((await answerPrice('What is the rate for soybean?', 'en', 'Hingoli')).text).toContain('cotton only');
    expect((await answerPrice('What is the 7-day forecast for APMC Akhadabalapur in Nanded?', 'en')).text)
      .toContain('market and district do not match');
  });
});

it('ranks prices on one reporting day and keeps the middle price tied to a real quote', () => {
  const quote = (market: string, latestPrice: number, latestDate = '2026-12-10'): CottonSeries => ({
    district: 'Nanded', variety: 'Other', market, latestDate, latestPrice,
    observations: 12, latestSource: 'recent', archiveDate: null,
  });
  const low = quote('Lowest Mandi', 7800);
  const middle = quote('Middle Mandi', 8000);
  const upperMiddle = quote('Upper Middle Mandi', 8800);
  const high = quote('Highest Mandi', 9100);
  const today = quote('Today Mandi', 8100, '2026-12-11');
  const entries = [high, middle, quote('Old Mandi', 9700, '2026-12-09'), low, upperMiddle, today];

  expect(rankDailyCottonPrices(entries, '2026-12-10')).toEqual({
    date: '2026-12-10', count: 4, highest: high, middle, lowest: low,
  });
  expect(rankDailyCottonPrices(entries, '2026-12-11')).toMatchObject({
    date: '2026-12-11', count: 1, middle: today,
  });
  expect(rankDailyCottonPrices(entries, '2026-12-12')).toMatchObject({ date: '2026-12-11' });
  expect(rankDailyCottonPrices(entries, '2026-12-08')).toBeNull();
});

