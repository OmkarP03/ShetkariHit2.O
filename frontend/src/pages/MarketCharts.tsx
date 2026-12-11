import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import CottonPriceChart, { type ChartKind } from '@/components/CottonPriceChart';
import Icon from '@/components/WorkspaceIcon';
import { useI18n } from '@/i18n';
import {
  cottonCatalog, cottonPriceSource, cottonSeriesId, fetchCottonReportHistory, marketDate,
  OFFICIAL_COTTON_SOURCE, RECENT_COTTON_SOURCE, type CottonSeries,
} from '@/services/cottonForecast';

type Filters = { market: CottonSeries; from: string; to: string };
type ReportHistory = Awaited<ReturnType<typeof fetchCottonReportHistory>>;

function choices(values: string[]) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

export default function MarketCharts() {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<CottonSeries[]>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    cottonCatalog().then(({ series }) => { if (active) setCatalog(series); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [retry]);

  return <div className="page-shell">
    <header className="workspace-title">
      <div><h1>{t('charts.title')}</h1><p>{t('charts.intro')}</p></div>
      <Link className="detail-link" to="/market">{t('workspace.market')}<Icon name="arrow" /></Link>
    </header>
    {catalog?.length ? <ChartExplorer catalog={catalog} /> : error
      ? <div className="notice-card error-notice" role="alert">
        <p>{t('dashboard.dataError')}</p>
        <button className="detail-link" type="button" onClick={() => { setError(false); setRetry(retry + 1); }}>{t('common.retry')}</button>
      </div>
      : <p role="status">{t(catalog ? 'charts.noData' : 'common.loading')}</p>}
  </div>;
}

function ChartExplorer({ catalog }: { catalog: CottonSeries[] }) {
  const { lang, t } = useI18n();
  const today = marketDate();
  const initial = catalog.find((market) => market.latestSource !== 'archive') ?? catalog[0];
  const [district, setDistrict] = useState(initial.district);
  const [apmc, setApmc] = useState(initial.market);
  const [variety, setVariety] = useState(initial.variety);
  const firstDate = new Date(Date.parse(today + 'T00:00:00Z') - 13 * 86_400_000).toISOString().slice(0, 10);
  const [applied, setApplied] = useState<Filters>({ market: initial, from: firstDate, to: today });
  const [invalidDates, setInvalidDates] = useState(false);
  const [kind, setKind] = useState<ChartKind>('line');
  const [result, setResult] = useState<{ filters: Filters; data?: ReportHistory }>();
  const districts = choices(catalog.map((item) => item.district));
  const inDistrict = catalog.filter((item) => item.district === district);
  const apmcs = choices(inDistrict.map((item) => item.market));
  const apmcValue = apmcs.includes(apmc) ? apmc : inDistrict[0].market;
  const inMarket = inDistrict.filter((item) => item.market === apmcValue);
  const selected = inMarket.find((item) => item.variety === variety) ?? inMarket[0];
  const data = result?.filters === applied ? result.data : undefined;
  const pending = result?.filters !== applied;
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const formatDate = (value: string) => date.format(new Date(value + 'T00:00:00Z'));

  useEffect(() => {
    const request = new AbortController();
    fetchCottonReportHistory(applied.market, applied.from, applied.to, request.signal)
      .then((history) => { if (!request.signal.aborted) setResult({ filters: applied, data: history }); })
      .catch(() => { if (!request.signal.aborted) setResult({ filters: applied }); });
    return () => request.abort();
  }, [applied]);

  function show(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = String(form.get('from') ?? '');
    const to = String(form.get('to') ?? '');
    const invalid = !from || !to || from > to || to > today;
    setInvalidDates(invalid);
    if (!invalid) setApplied({ market: selected, from, to });
  }

  return <>
    <form className="white-card" onSubmit={show}>
      <div className="field-grid market-chart-fields">
        <label><span>{t('forecast.district')}</span>
          <select value={district} onChange={(event) => { setDistrict(event.target.value); setApmc(''); setVariety(''); }}>
            {districts.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label><span>{t('charts.apmc')}</span>
          <select value={apmcValue} onChange={(event) => { setApmc(event.target.value); setVariety(''); }}>
            {apmcs.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label><span>{t('compare.variety')}</span>
          <select value={selected.variety} onChange={(event) => setVariety(event.target.value)}>
            {choices(inMarket.map((item) => item.variety)).map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label><span>{t('charts.from')}</span>
          <input className="field" name="from" required type="date" max={today} defaultValue={firstDate} onInput={() => setInvalidDates(false)} />
        </label>
        <label><span>{t('charts.to')}</span>
          <input className="field" name="to" required type="date" max={today} defaultValue={today} onInput={() => setInvalidDates(false)} />
        </label>
        <button className="hero-action market-chart-apply" type="submit">{t('charts.show')}<Icon name="arrow" /></button>
      </div>
      {invalidDates && <p className="mt-2 text-sm text-danger" role="alert">{t('charts.invalidDates')}</p>}
    </form>

    <section className="white-card market-chart-panel" aria-labelledby="market-chart-title">
      <div className="cotton-rankings-heading">
        <div>
          <h2 id="market-chart-title">{applied.market.market}</h2>
          <p>{applied.market.district} · {applied.market.variety} · {formatDate(applied.from)} – {formatDate(applied.to)}</p>
        </div>
        <label className="market-chart-kind"><span>{t('charts.kind')}</span>
          <select className="field" value={kind} onChange={(event) => setKind(event.target.value as ChartKind)}>
            {(['line', 'bar', 'pie'] as const).map((type) => <option key={type} value={type}>{t(`charts.${type}`)}</option>)}
          </select>
        </label>
      </div>
      {pending && <p className="mt-4" role="status">{t('charts.loading')}</p>}
      {!pending && !data && <p className="mt-4 text-danger" role="alert">{t('dashboard.dataError')}</p>}
      {data && <>
        {data.partial && <p className="freshness-warning" role="status">{t('charts.partial')}</p>}
        {!data.reports.length ? <p className="empty-panel mt-4">{t('charts.noData')}</p> : <>
          <p className="market-chart-metric">{t(kind === 'pie' ? 'charts.priceBands' : 'charts.metric')} · {t('charts.count', {
            count: number.format(data.reports.length),
          })}</p>
          <CottonPriceChart kind={kind} quotes={data.reports} />
          {kind === 'line' && <p className="text-sm text-ink-muted">{t('charts.gaps')}</p>}
        </>}
      </>}
    </section>

    {!!data?.reports.length && <details className="white-card market-chart-panel">
      <summary className="cursor-pointer font-bold">{t('charts.table')}</summary>
      <div className="market-directory"><table>
        <caption className="sr-only">{t('charts.table')}</caption>
        <thead><tr><th scope="col">{t('dashboard.observed')}</th><th scope="col">{t('charts.metric')}</th>
          <th scope="col">{t('charts.source')}</th></tr></thead>
        <tbody>{[...data.reports].reverse().map((quote) => <tr key={quote.date}>
          <td><time dateTime={quote.date}>{formatDate(quote.date)}</time></td>
          <td className="market-table-price">₹{number.format(quote.price)}</td>
          <td><a className="detail-link" href={cottonPriceSource(quote.source).url} target="_blank" rel="noreferrer">
            {quote.source === 'official' ? t('directory.officialReport') : cottonPriceSource(quote.source).label}
          </a></td>
        </tr>)}</tbody>
      </table></div>
    </details>}
    <p className="mt-4 text-sm text-ink-muted">{t('charts.coverage')}{' '}
      <a className="detail-link" href={RECENT_COTTON_SOURCE} target="_blank" rel="noreferrer">India API</a>{' · '}
      <a className="detail-link" href={OFFICIAL_COTTON_SOURCE} target="_blank" rel="noreferrer">{t('directory.officialReport')}</a>
    </p>
  </>;
}
