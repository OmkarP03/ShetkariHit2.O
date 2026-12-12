import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import Icon from '@/components/WorkspaceIcon';
import {
  compareCottonForecasts, cottonCatalog, cottonPriceSource, cottonSeriesId, isCurrentSeries, marketDate, selectCottonSeries,
  storeCottonSeries, type CottonPrediction, type CottonSeries,
} from '@/services/cottonForecast';

export default function PricePrediction() {
  const { profile } = useAuth();
  const { lang, t } = useI18n();
  const [params] = useSearchParams();
  const requested = params.get('series');
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof cottonCatalog>>>();
  const [catalogError, setCatalogError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeHorizon, setActiveHorizon] = useState(7);
  const [result, setResult] = useState<{ key: string; forecasts?: Awaited<ReturnType<typeof compareCottonForecasts>> }>();

  useEffect(() => {
    let active = true;
    cottonCatalog().then((data) => {
      if (active) setCatalog({ ...data, series: data.series.filter((item) => item.observations > 1) });
    }).catch(() => {
      if (active) setCatalogError(true);
    });
    return () => { active = false; };
  }, [retry]);

  const series = catalog?.series ?? [];
  const today = marketDate();
  const selection = series.find((item) => cottonSeriesId(item) === (selectedId ?? requested))
    ?? selectCottonSeries(series, profile?.district);
  const key = selection ? cottonSeriesId(selection) + today : null;

  useEffect(() => {
    if (!selection || !key) return;
    let active = true;
    compareCottonForecasts(selection, today).then((forecasts) => {
      if (active) setResult({ key, forecasts });
    }).catch(() => {
      if (active) setResult({ key });
    });
    return () => { active = false; };
  }, [selection, key, today]);

  const forecasts = key && result?.key === key ? result.forecasts : undefined;
  const districts = [...new Set(series.map((item) => item.district))].sort();
  const districtSeries = series.filter((item) => item.district === selection?.district);
  const currentAlternatives = series.filter((item) => item !== selection && item.latestSource !== 'archive' && isCurrentSeries(item, today))
    .sort((a, b) => Number(b.district === selection?.district) - Number(a.district === selection?.district)
      || Number(b.variety === selection?.variety) - Number(a.variety === selection?.variety))
    .slice(0, 3);
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const money = (value: number) => `₹${Math.round(value).toLocaleString(locale)}`;
  const date = (value: string) => new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(value + 'T00:00:00Z'));

  function choose(item: CottonSeries | undefined) {
    if (!item) return;
    setSelectedId(cottonSeriesId(item));
    storeCottonSeries(item);
  }

  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('forecast.title')}</h1><p>{t('forecast.subtitle')}</p></div>
        <Link to="/market" className="detail-link">{t('workspace.market')}<Icon name="arrow" /></Link>
      </header>

      {catalogError && <section className="notice-card error-notice" role="alert">
        <p>{t('dashboard.dataError')}</p>
        <button className="detail-link mt-3" onClick={() => { setCatalogError(false); setRetry(retry + 1); }}>{t('forecast.retry')}</button>
      </section>}
      {!catalog && !catalogError && <p role="status">{t('common.loading')}</p>}
      {catalog && !selection && <p className="empty-panel">{t('forecast.noSeries')}</p>}
      {selection && <>
        <section className="white-card">
          <div className="field-grid">
            <label><span>{t('forecast.district')}</span>
              <select value={selection.district} onChange={(event) => {
                const options = series.filter((item) => item.district === event.target.value);
                choose(options.find((item) => isCurrentSeries(item, today)) ?? options[0]);
              }}>
                {districts.map((district) => <option key={district}>{district}</option>)}
              </select>
            </label>
            <label><span>{t('forecast.marketVariety')}</span>
              <select value={cottonSeriesId(selection)} onChange={(event) => {
                choose(districtSeries.find((item) => cottonSeriesId(item) === event.target.value));
              }}>
                {districtSeries.map((item) => <option key={cottonSeriesId(item)} value={cottonSeriesId(item)}>
                  {item.market} · {item.variety}
                </option>)}
              </select>
            </label>
          </div>
        </section>

        <div className="forecast-modes" role="group" aria-label={t('forecast.horizon')}>
          {[1, 7, 30].map((days) => (
            <button key={days} aria-pressed={days === activeHorizon} onClick={() => setActiveHorizon(days)}>
              {t(days === 1 ? 'forecast.oneDay' : 'forecast.days', { days: days.toLocaleString(locale) })}
            </button>
          ))}
        </div>

        {key && result?.key !== key && <p role="status" className="skeleton-block mt-4 rounded-card p-4">{t('common.loading')}</p>}
        {key && result?.key === key && !forecasts && <p role="alert" className="notice-card error-notice">{t('forecast.predictionError')}</p>}
        {forecasts && <div className="forecast-comparison">
          <section className="white-card min-w-0" aria-labelledby="market-forecast-heading">
            <h2 id="market-forecast-heading">{t('forecast.marketForecast')}</h2>
            {forecasts.market.status === 'ready' ? <>
              <p className="data-note">{t('forecast.latest', {
                date: date(forecasts.market.basis.date), price: money(forecasts.market.basis.modal_price),
              })}</p>
              <a className="detail-link" href={cottonPriceSource(forecasts.market.basis.source).url} target="_blank" rel="noreferrer">
                {t(forecasts.market.basis.source === 'official' ? 'directory.officialReport' : 'forecast.recentSource')}
              </a>
              <ForecastEstimate prediction={forecasts.market.predictions.find((item) => item.horizon_days === activeHorizon)}
                date={date} money={money} locale={locale} />
            </> : <>
              <p className="forecast-message">{forecasts.market.status === 'stale'
                ? t('forecast.staleBody', { date: date(forecasts.market.basis.date) }) : t('forecast.noMarketData')}</p>
              {currentAlternatives.length > 0 && <div className="mt-3">
                <h3 className="text-sm font-bold">{t('forecast.alternatives')}</h3>
                <ul>{currentAlternatives.map((item) => <li key={cottonSeriesId(item)}>
                  <button className="detail-link text-left" onClick={() => choose(item)}>
                    {item.market} · {item.district} · {item.variety} · {date(item.latestDate)}
                  </button>
                </li>)}</ul>
              </div>}
            </>}
          </section>

          <section className="white-card min-w-0" aria-labelledby="archive-forecast-heading">
            <h2 id="archive-forecast-heading">{t('forecast.archiveForecast')}</h2>
            {forecasts.archive.status === 'ready' ? <>
              <p className="data-note">{t('forecast.latest', {
                date: date(forecasts.archive.basis.date), price: money(forecasts.archive.basis.modal_price),
              })}</p>
              <p className="text-sm text-ink-muted">{t('forecast.historicalBody')}</p>
              <ForecastEstimate prediction={forecasts.archive.predictions.find((item) => item.horizon_days === activeHorizon)}
                date={date} money={money} locale={locale} historical />
            </> : <p className="forecast-message">{t('forecast.noArchiveData')}</p>}
          </section>
        </div>}
      </>}
      {catalog && <section className="white-card model-note">
        <h2>{t('forecast.about')}</h2>
        <p className="mt-2 text-sm text-ink-muted">{t('forecast.aboutBody', { date: date(catalog.trainedThrough) })}</p>
      </section>}
    </div>
  );
}

function ForecastEstimate({ prediction, date, money, locale, historical = false }: {
  prediction?: CottonPrediction;
  date: (value: string) => string;
  money: (value: number) => string;
  locale: string;
  historical?: boolean;
}) {
  const { t } = useI18n();
  if (!prediction) return <p role="alert" className="notice-card error-notice">{t('forecast.predictionError')}</p>;
  return <>
    <div className="forecast-hero" aria-live="polite">
      <div className="forecast-heading">
        <div>
          <p className="forecast-label">{t('forecast.estimate', { days: prediction.horizon_days.toLocaleString(locale) })}</p>
          <h3 className="forecast-amount">{money(prediction.predicted_price)} <span>{t('dashboard.unit')}</span></h3>
        </div>
        <span className={`confidence confidence-${prediction.confidence}`}>
          {t(historical ? 'forecast.historical' : `forecast.${prediction.confidence}`)}
        </span>
      </div>
      <div className="range-track" aria-hidden="true"><span /><i /></div>
      <div className="range-values">
        <span>{money(prediction.range_80_low)}</span>
        <span>{t(prediction.anchor_only ? 'forecast.indicativeRange' : 'forecast.range')}</span>
        <span>{money(prediction.range_80_high)}</span>
      </div>
      <div className="forecast-meta">
        <div><small>{t('forecast.target')}</small><strong>{date(prediction.target_date)}</strong></div>
        {prediction.validation_mape != null && <div><small>{t('forecast.validation')}</small>
          <strong>{prediction.validation_mape.toLocaleString(locale, { maximumFractionDigits: 2 })}%</strong>
        </div>}
      </div>
    </div>
    {prediction.anchor_only && <p className="freshness-warning">{t('forecast.anchorOnly')}</p>}
  </>;
}
