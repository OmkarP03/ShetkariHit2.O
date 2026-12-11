import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import Icon from '@/components/WorkspaceIcon';
import { cottonCatalog, cottonPriceSource, cottonSeriesId, OFFICIAL_COTTON_SOURCE, type CottonSeries } from '@/services/cottonForecast';

const PAGE_SIZE = 15;

export default function MarketPrices() {
  const { lang, t } = useI18n();
  const [rows, setRows] = useState<CottonSeries[]>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [district, setDistrict] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);

  useEffect(() => {
    let active = true;
    cottonCatalog().then(({ series }) => {
      if (active) setRows(series);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [retry]);

  const districts = [...new Set(rows?.map((row) => row.district))].sort();
  const filtered = rows?.filter((row) => (!district || row.district === district)
    && `${row.market} ${row.variety} ${row.district}`.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <div className="page-shell">
      <header className="workspace-title">
        <div><h1>{t('workspace.market')}</h1><p>{t('directory.subtitle')}</p></div>
        <div className="flex flex-wrap gap-3">
          <Link className="detail-link" to="/advisor">{t('farmAdvisor.title')}<Icon name="arrow" /></Link>
          <Link className="detail-link" to="/market/charts">{t('charts.title')}<Icon name="chart" /></Link>
          <a className="detail-link" href="https://data.gov.in/catalog/current-daily-price-various-commodities-various-markets-mandi"
            target="_blank" rel="noreferrer">{t('directory.official')}<Icon name="arrow" /></a>
        </div>
      </header>
      <section className="white-card">
        <div className="field-grid">
          <label><span>{t('forecast.district')}</span>
            <select value={district} onChange={(event) => { setDistrict(event.target.value); setPage(0); }}>
              <option value="">{t('directory.allDistricts')}</option>
              {districts.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label><span>{t('directory.search')}</span>
            <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
          </label>
        </div>
      </section>
      <p className="mt-3 text-sm text-ink-muted">{t('directory.coverage')}{' '}
        <a className="detail-link" href={OFFICIAL_COTTON_SOURCE} target="_blank" rel="noreferrer">{t('directory.officialReport')}</a>
      </p>
      {error && <section className="notice-card error-notice" role="alert">
        <p>{t('dashboard.dataError')}</p>
        <button className="detail-link mt-3" onClick={() => { setError(false); setRetry(retry + 1); }}>{t('forecast.retry')}</button>
      </section>}
      {!rows && !error && <p className="mt-4" role="status">{t('common.loading')}</p>}
      {rows && !visible.length && <p className="empty-panel mt-4">{t('directory.noMatches')}</p>}
      {!!visible.length && <section className="market-directory">
        <table>
          <caption className="sr-only">{t('directory.subtitle')}</caption>
          <thead><tr>
            <th scope="col">{t('forecast.marketVariety')}</th><th scope="col">{t('directory.price')}</th>
            <th scope="col">{t('dashboard.observed')}</th><th scope="col" className="sr-only">{t('forecast.title')}</th>
          </tr></thead>
          <tbody>{visible.map((row) => {
            const source = cottonPriceSource(row.latestSource);
            return <tr key={cottonSeriesId(row)}>
            <td><strong>{row.market}</strong><small>{row.district} · {row.variety}</small></td>
            <td className="market-table-price">₹{row.latestPrice.toLocaleString(locale)}<small>{t('dashboard.unit')}</small></td>
            <td><time dateTime={row.latestDate}>{date.format(new Date(row.latestDate + 'T00:00:00Z'))}</time>
              {source.url && <small><a href={source.url} target="_blank" rel="noreferrer">
                {row.latestSource === 'official' ? t('directory.officialReport') : source.label}
              </a></small>}
            </td>
            <td>{row.observations > 1 && <Link className="detail-link" aria-label={`${t('directory.estimate')} · ${row.market} · ${row.variety}`}
              to={`/prices?${new URLSearchParams({ series: cottonSeriesId(row) })}`}>
              {t('directory.estimate')}<Icon name="arrow" />
            </Link>}</td>
            </tr>;
          })}</tbody>
        </table>
        <div className="market-pagination">
          <button disabled={page === 0} onClick={() => setPage(page - 1)}>{t('common.back')}</button>
          <span aria-live="polite">{page * PAGE_SIZE + 1}–{page * PAGE_SIZE + visible.length} / {filtered.length}</span>
          <button disabled={(page + 1) * PAGE_SIZE >= filtered.length} onClick={() => setPage(page + 1)}>{t('common.next')}</button>
        </div>
      </section>}
    </div>
  );
}
