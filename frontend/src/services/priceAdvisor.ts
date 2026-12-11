import {
  cottonCatalog, cottonPriceSource, cottonSeriesId, isCurrentSeries, marketDate, predictCotton, type CottonSeries,
} from './cottonForecast';

export type PriceContext = { district: string; market?: string; variety?: string; horizon?: number };
export type AdvisorAnswer = { text: string; source: 'cotton-model' | 'gemini'; links?: { label: string; to: string }[]; context?: PriceContext };

const aliases: Record<string, string> = {
  Akola: 'अकोला', Amravati: 'अमरावती', Amarawati: 'अमरावती', Buldhana: 'बुलढाणा', Jalgaon: 'जळगाव',
  Yavatmal: 'यवतमाळ', Wardha: 'वर्धा', Washim: 'वाशीम', Nagpur: 'नागपूर', Nashik: 'नाशिक', Pune: 'पुणे',
  Nanded: 'नांदेड', Jalna: 'जालना', Beed: 'बीड', Hingoli: 'हिंगोली', Parbhani: 'परभणी', Dhule: 'धुळे',
  Chandrapur: 'चंद्रपूर', Gadchiroli: 'गडचिरोली', Nandurbar: 'नंदुरबार', Ahilyanagar: 'अहिल्यानगर',
  'Chhatrapati Sambhajinagar': 'छत्रपती संभाजीनगर', 'APMC Akhadabalapur': 'आखाडा बाळापूर',
  'Hadgaon(Tamsa)': 'हदगाव तामसा', 'APMC Kinwat': 'किनवट', Desi: 'देशी',
};

const normalize = (value: string) => value.toLowerCase().normalize('NFKC')
  .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - '०'.charCodeAt(0)))
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const contains = (text: string, name: string) => [name, aliases[name]].filter(Boolean).some((term) => {
  const token = normalize(term);
  const words = ` ${text} `;
  return words.includes(` ${token} `) || ['मध्ये', 'चा', 'चे', 'च्या', 'ला', 'मध्येचा', 'तील', 'त'].some((suffix) => words.includes(` ${token}${suffix} `));
});
const forecastWords = /\b(forecasts?|predict|prediction|tomorrow|week|next|future)\b|अंदाज|पुढील|पुढचे|पुढच्या|उद्या|आठवड/iu;
const otherCrop = /\b(soybean|onion|wheat|tur|maize|rice|paddy|sugarcane|jowar)\b|सोयाबीन|कांदा|गहू|तूर|मका|भात|ऊस|ज्वारी/iu;
const inputRate = /\b(fertilizer|pesticide|spray|dose|dosage|seed rate)\b|खताचा दर|फवारणीचा दर|औषधाचा दर|बियाण्याचा दर/iu;
const historical = /\b20\d{2}\b|\b(yesterday|historical|history|last month)\b|कालचा|कालचे|गेल्या महिन्या|ऐतिहासिक/iu;

export async function answerPrice(question: string, language: string, profileDistrict?: string | null, previous?: PriceContext): Promise<AdvisorAnswer> {
  const mr = /[\u0900-\u097f]/.test(question) || language === 'mr' && !/[a-z]/i.test(question);
  const reply = (text: string, context?: PriceContext, links?: AdvisorAnswer['links']): AdvisorAnswer =>
    ({ text, source: 'cotton-model', context, links });
  const query = normalize(question);
  if (otherCrop.test(question) || inputRate.test(question)) return reply(mr
    ? 'बाजारभाव विभागात फक्त कापसाचे बाजारभाव आणि अंदाज उपलब्ध आहेत.'
    : 'The market advisor has reported prices and estimates for cotton only.');
  if (historical.test(query)) return reply(mr
    ? 'विशिष्ट जुन्या तारखांचे भाव पाहण्यासाठी बाजारभावाचे आलेख वापरा.'
    : 'Use Market charts to look up cotton prices for a specific historical date range.', undefined,
  [{ label: mr ? 'बाजारभावाचे आलेख' : 'Market charts', to: '/market/charts' }]);

  const today = marketDate();
  const { series } = await cottonCatalog();
  const rows = series.filter((row) => row.latestDate <= today);
  const districts = [...new Set(rows.map((row) => row.district))];
  const explicitDistrict = [...districts].sort((a, b) => b.length - a.length).find((name) => contains(query, name));
  const mentioned = rows.filter((row) => contains(query, row.market));
  const shortNames = mentioned.length ? mentioned : rows.filter((row) => row.market.startsWith('APMC ')
    && row.market.slice(5) !== row.district && contains(query, row.market.slice(5)));
  const namedRows = explicitDistrict ? shortNames.filter((row) => row.district === explicitDistrict) : shortNames;
  const namedMarkets = [...new Set(namedRows.map((row) => `${row.district} · ${row.market}`))];
  if (explicitDistrict && shortNames.length && !namedRows.length) return reply(mr
    ? 'बाजार आणि जिल्हा जुळत नाहीत. कृपया बाजार किंवा जिल्हा पुन्हा सांगा.'
    : 'That market and district do not match. Please check the market or district name.');
  if (namedMarkets.length > 1) return reply((mr ? 'यापैकी कोणता बाजार? ' : 'Which of these markets do you mean? ') + namedMarkets.join(', '));
  const named = namedRows[0];
  const district = explicitDistrict ?? named?.district ?? previous?.district
    ?? districts.find((name) => normalize(name) === normalize(profileDistrict ?? ''));
  if (!district) return reply(mr ? 'कापसाचा भाव कोणत्या जिल्ह्यात किंवा बाजारात हवा?' : 'Which district or APMC do you mean for cotton prices?');
  if (!named && /\bapmc\b/i.test(question)) return reply(mr
    ? 'बाजाराचे नाव जुळले नाही. बाजार समितीचे पूर्ण नाव लिहा.'
    : 'I could not match that APMC. Please give the full market name.', { district });

  const asksPrice = /\b(today|current|latest|rates?|prices?)\b|आज|भाव|किंमत|दर/i.test(query);
  const questionHorizon = /\b(\d{1,3})\s*(?:days?|दिवस)/u.exec(query);
  const wantsForecast = forecastWords.test(query) || Boolean(questionHorizon) || Boolean(previous?.horizon && !asksPrice);
  const horizon = questionHorizon ? Number(questionHorizon[1])
    : /\b(month)\b|महिना/.test(query) ? 30 : /\btomorrow\b|उद्या/.test(query) ? 1 : previous?.horizon ?? 7;
  if (wantsForecast && ![1, 7, 30].includes(horizon)) return reply(mr
    ? 'उपलब्ध अंदाज कालावधी १, ७ किंवा ३० दिवस आहेत.'
    : 'Choose a forecast horizon of 1, 7 or 30 days.', { district });

  let market = named?.market ?? (previous?.district === district ? previous.market : undefined);
  const available = rows.filter((row) => row.district === district);
  const marketOptions = [...new Set(available.map((row) => row.market))];
  if (!market && marketOptions.length === 1) market = marketOptions[0];
  const marketRows = market ? available.filter((row) => row.market === market) : available;
  const variety = marketRows.find((row) => contains(query, row.variety))?.variety
    ?? (previous?.market === market && previous?.district === district ? previous.variety : undefined);
  const matching = variety ? marketRows.filter((row) => row.variety === variety) : marketRows;
  const context = { district, market, variety, horizon: wantsForecast ? horizon : undefined };
  if (!matching.length) return reply(mr ? 'या निवडीसाठी कापसाची नोंद उपलब्ध नाही.' : 'No cotton reports match that selection.', context);

  const locale = mr ? 'mr-IN' : 'en-IN';
  const money = (value: number) => '₹' + value.toLocaleString(locale, { maximumFractionDigits: 2 });
  const date = (value: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(`${value}T00:00:00Z`));
  const source = (row: CottonSeries) => cottonPriceSource(row.latestSource).label;
  const unit = mr ? 'प्रति क्विंटल' : 'per quintal';
  if (!wantsForecast) {
    const quotes = matching.slice(0, 3).map((row) =>
      `${row.market} · ${row.variety}: ${money(row.latestPrice)} ${unit} · ${date(row.latestDate)} · ${source(row)}`);
    return reply([mr ? `${district} येथील शेवटच्या नोंदी` : `Latest available cotton reports for ${district}`, ...quotes].join('\n'), context,
      [{ label: mr ? 'बाजारभाव' : 'Market prices', to: '/market' }]);
  }
  if (!market) return reply((mr ? 'अंदाज कोणत्या बाजारासाठी हवा? उपलब्ध बाजार: ' : 'Which market should I forecast? Available markets: ')
    + marketOptions.slice(0, 6).join(', '), context);
  if (matching.length > 1) return reply((mr ? 'कापसाचा कोणता वाण? ' : 'Which cotton variety? ')
    + matching.map((row) => row.variety).join(', '), context);
  const seriesRow = matching[0];
  if (!isCurrentSeries(seriesRow, today) || seriesRow.observations < 2) return reply(mr
    ? `शेवटचा भाव ${date(seriesRow.latestDate)} रोजी ${money(seriesRow.latestPrice)} ${unit} होता. सध्याच्या अंदाजासाठी पुरेशा अलीकडच्या नोंदी नाहीत.`
    : `The last report was ${money(seriesRow.latestPrice)} ${unit} on ${date(seriesRow.latestDate)}. A current estimate needs at least two observations and a report from the past 30 days.`, context);
  const estimate = (await predictCotton(seriesRow, today)).find((item) => item.horizon_days === horizon);
  if (!estimate) return reply(mr ? 'या कालावधीचा अंदाज उपलब्ध नाही.' : 'No estimate is available for this horizon.', context);
  return reply([
    `${seriesRow.market} · ${seriesRow.variety} · ${district}`,
    `${mr ? 'अंदाज' : 'Estimate'} · ${date(estimate.target_date)}: ${money(estimate.predicted_price)} ${unit}`,
    `${mr ? 'सामान्य ८०% पट्टा' : 'Typical 80% range'}: ${money(estimate.range_80_low)}–${money(estimate.range_80_high)}`,
    `${mr ? 'आधारभाव' : 'Latest input'}: ${money(estimate.latest_price)} · ${date(estimate.latest_price_date)} · ${source(seriesRow)}`,
    estimate.anchor_only ? (mr ? 'अंदाजासाठी शेवटचा भाव वापरला आहे.' : 'This estimate uses the last reported price.') : '',
    estimate.validation_mape == null ? '' : `${mr ? 'पडताळणीतील सरासरी टक्केवारीची चूक' : 'Validation MAPE'}: ${estimate.validation_mape.toFixed(2)}%`,
  ].filter(Boolean).join('\n'), { ...context, variety: seriesRow.variety }, [
    { label: mr ? 'अंदाज पाहा' : 'View forecast', to: `/prices?${new URLSearchParams({ series: cottonSeriesId(seriesRow) })}` },
  ]);
}
