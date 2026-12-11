import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '@/components/WorkspaceIcon';
import { useI18n } from '@/i18n';
import {
  cottonCatalog, cottonHistoryCsv, cottonPriceHistory, cottonSeriesId, marketDate, MAX_COTTON_DATA_AGE, type CottonSeries,
} from '@/services/cottonForecast';

type History = Awaited<ReturnType<typeof cottonPriceHistory>>;
const DAY_MS = 86_400_000;

function isRecentQuote(date: string, today: string) {
  const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - MAX_COTTON_DATA_AGE * DAY_MS).toISOString().slice(0, 10);
  return date >= cutoff && date <= today;
}

function downloadHistory(markets: CottonSeries[], history: History, through: string) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', cottonHistoryCsv(markets, history)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `cotton-market-history-${through}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function estimateNet(price: number, quantityText: string, travelText: string, commissionText: string) {
  const quantity = Number(quantityText);
  const travel = Number(travelText);
  const commission = Number(commissionText);
  if (![quantity, travel, commission].every(Number.isFinite) || quantity <= 0 || travel < 0 || commission < 0 || commission > 100) return null;
  const gross = price * quantity;
  const net = gross * (1 - commission / 100) - travel;
  return Number.isFinite(net) ? net : null;
}

export default function MarketComparison() {
  const { lang, t } = useI18n();
  const [params] = useSearchParams();
  const [series, setSeries] = useState<CottonSeries[]>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [varietyInput, setVariety] = useState('');
  const [firstInput, setFirst] = useState('');
  const [secondInput, setSecond] = useState('');
  const [historyResult, setHistoryResult] = useState<{ key: string; data?: History }>();
  const [days, setDays] = useState(30);
  const [quantity, setQuantity] = useState('10');
  const [firstTravel, setFirstTravel] = useState('');
  const [secondTravel, setSecondTravel] = useState('');
  const [firstFee, setFirstFee] = useState('');
  const [secondFee, setSecondFee] = useState('');
  const today = marketDate();

  useEffect(() => {
    let mounted = true;
    cottonCatalog().then(({ series }) => { if (mounted) setSeries(series); })
      .catch(() => { if (mounted) setError(true); });
    return () => { mounted = false; };
  }, [retry]);

  const requested = series?.find((market) => cottonSeriesId(market) === params.get('series'));
  const variety = varietyInput || requested?.variety || series?.[0]?.variety || '';
  const markets = series?.filter((market) => market.variety === variety) ?? [];
  const first = markets.find((market) => cottonSeriesId(market) === firstInput)
    ?? (requested?.variety === variety ? requested : undefined) ?? markets[0];
  const second = markets.find((market) => market !== first && cottonSeriesId(market) === secondInput)
    ?? markets.find((market) => market !== first);
  const firstId = first ? cottonSeriesId(first) : '';
  const secondId = second ? cottonSeriesId(second) : '';
  const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const historyKey = JSON.stringify([firstId, secondId, cutoff]);
  const history = historyResult?.key === historyKey ? historyResult.data : undefined;
  const dates = [...new Set(history?.flatMap((observations) => observations.map(({ date }) => date)))].sort().reverse();
  const lookup = history?.map((observations) => new Map(observations.map((quote) => [quote.date, quote.price])));
  const names = [...new Set(series?.map((market) => market.variety))].sort();

  useEffect(() => {
    if (!firstId) return;
    let mounted = true;
    cottonPriceHistory([firstId, secondId], cutoff, today)
      .then((data) => { if (mounted) setHistoryResult({ key: historyKey, data }); })
      .catch(() => { if (mounted) setHistoryResult({ key: historyKey }); });
    return () => { mounted = false; };
  }, [firstId, secondId, cutoff, today, historyKey]);

  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const formatMoney = new Intl.NumberFormat(locale, { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const dateLabel = (value: string) => dateFormat.format(new Date(value + 'T00:00:00Z'));
  const money = (value: number | null | undefined) => value == null ? '—' : formatMoney.format(value);
  const sameDate = first && second && first.latestDate === second.latestDate;

  function options(exclude?: string) {
    return markets.filter((market) => cottonSeriesId(market) !== exclude).map((market) => {
      const id = cottonSeriesId(market);
      return <option value={id} key={id}>{market.market} · {market.district}</option>;
    });
  }

  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('compare.title')}</h1><p>{t('compare.intro')}</p></div>
        <Link className="detail-link" to="/market">{t('workspace.market')}<Icon name="arrow" /></Link>
      </header>
      {!series && !error && <p role="status">{t('common.loading')}</p>}
      {error && <section className="notice-card error-notice" role="alert">
        <p>{t('dashboard.dataError')}</p><button className="detail-link" onClick={() => { setError(false); setRetry(retry + 1); }}>{t('common.retry')}</button>
      </section>}
      {first && <>
        <section className="white-card">
          <div className="field-grid lg:!grid-cols-3">
            <label><span>{t('compare.variety')}</span><select value={variety} onChange={(event) => { setVariety(event.target.value); setFirst(''); setSecond(''); }}>
              {names.map((name) => <option key={name}>{name}</option>)}
            </select></label>
            <label><span>{t('compare.first')}</span><select value={firstId} onChange={(event) => setFirst(event.target.value)}>{options()}</select></label>
            <label><span>{t('compare.second')}</span><select value={secondId} disabled={!second}
              onChange={(event) => setSecond(event.target.value)}>
              {!second && <option value="">{t('compare.noSecond')}</option>}{options(firstId)}
            </select></label>
          </div>
        </section>

        <div className="compare-quote-grid">
          {[first, second].map((market, index) => market ? <section className="white-card" key={index}>
            <h2 className="font-bold">{market.market}</h2>
            <p className="text-sm text-ink-muted">{market.district} · {market.variety}</p>
            <p className="compare-price">{money(market.latestPrice)} <small>{t('dashboard.unit')}</small></p>
            <p className="text-sm text-ink-muted">{t('dashboard.observed')} · <time dateTime={market.latestDate}>{dateLabel(market.latestDate)}</time>
              {' '}<span className={isRecentQuote(market.latestDate, today) ? 'data-pill available' : 'data-pill'}>
                {t(isRecentQuote(market.latestDate, today) ? 'compare.recent' : 'compare.older')}
              </span>
            </p>
            {market.observations > 1 && <Link className="detail-link mt-2"
              to={`/prices?${new URLSearchParams({ series: cottonSeriesId(market) })}`}>{t('directory.estimate')}<Icon name="arrow" /></Link>}
          </section> : null)}
        </div>
        {second && !sameDate && <p className="freshness-warning">{t('compare.dateMismatch')}</p>}

        <section className="white-card mt-4">
          <h2 className="text-lg font-bold">{t('compare.netTitle')}</h2>
          <p className="text-sm text-ink-muted">{t('compare.netHint')}</p>
          <div className="field-grid mt-4">
            <label><span>{t('compare.quantity')}</span><input className="field" type="number" min="0.01" step="any"
              value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
          </div>
          <div className="compare-quote-grid">
            {[
              { market: first, travel: firstTravel, setTravel: setFirstTravel, fee: firstFee, setFee: setFirstFee },
              { market: second, travel: secondTravel, setTravel: setSecondTravel, fee: secondFee, setFee: setSecondFee },
            ].map(({ market, travel, setTravel, fee, setFee }, index) => market && <fieldset key={index} className="compare-cost">
              <legend className="font-bold">{market.market}</legend>
              <div className="field-grid">
                <label><span>{t('compare.travel')}</span><input className="field" type="number" min="0" step="any"
                  placeholder="0" value={travel} onChange={(event) => setTravel(event.target.value)} /></label>
                <label><span>{t('compare.commission')}</span><input className="field" type="number" min="0" max="100" step="any"
                  placeholder="0" value={fee} onChange={(event) => setFee(event.target.value)} /></label>
              </div>
              <p className="mt-2 font-bold">{t('compare.netAmount')} · <output>{money(estimateNet(market.latestPrice, quantity, travel, fee))}</output></p>
            </fieldset>)}
          </div>
        </section>

        <section className="mt-5" aria-labelledby="market-history-title">
          <div className="workspace-title !mb-2">
            <div><h2 id="market-history-title" className="text-xl font-bold">{t('compare.history')}</h2>
              <p>{t('compare.historyHint')}</p></div>
            <div className="flex flex-wrap items-center gap-3">
              <select className="field !h-10 !w-auto" aria-label={t('compare.window')} value={days} onChange={(event) => setDays(Number(event.target.value))}>
                {[30, 90, 365].map((count) => <option key={count} value={count}>{t('forecast.days', { days: count })}</option>)}
              </select>
              {history && dates.length > 0 && <button className="detail-link" type="button" onClick={() =>
                downloadHistory(second ? [first, second] : [first], history, today)}>{t('compare.download')}<Icon name="arrow" /></button>}
            </div>
          </div>
          {historyResult?.key !== historyKey && <p role="status">{t('common.loading')}</p>}
          {historyResult?.key === historyKey && !history && <p role="alert" className="text-danger">{t('dashboard.dataError')}</p>}
          {history && !dates.length && <p className="empty-panel">{t('compare.noHistory')}</p>}
          {dates.length > 0 && <div className="market-directory"><table>
            <caption className="sr-only">{t('compare.history')}</caption>
            <thead><tr><th scope="col">{t('dashboard.observed')}</th><th scope="col">{first.market}</th>
              {second && <th scope="col">{second.market}</th>}</tr></thead>
            <tbody>{dates.map((date) => <tr key={date}>
              <td><time dateTime={date}>{dateLabel(date)}</time></td>
              <td className="market-table-price">{money(lookup?.[0].get(date))}</td>
              {second && <td className="market-table-price">{money(lookup?.[1].get(date))}</td>}
            </tr>)}</tbody>
          </table></div>}
        </section>
      </>}
    </div>
  );
}
