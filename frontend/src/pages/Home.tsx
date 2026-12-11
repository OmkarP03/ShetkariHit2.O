import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import Icon from '@/components/WorkspaceIcon';
import {
  COTTON_REFRESH_MS, cottonCatalog, cottonSeriesId, isCurrentSeries, marketDate, rankDailyCottonPrices,
  type CottonSeries,
} from '@/services/cottonForecast';

const tools = [
  { to: '/market', icon: 'market', title: 'workspace.market', detail: 'dashboard.marketDetail' },
  { to: '/weather', icon: 'weather', title: 'workspace.weather', detail: 'dashboard.weatherDetail' },
  { to: '/schemes', icon: 'scheme', title: 'nav.schemes', detail: 'dashboard.schemesDetail' },
] as const;

export default function Home() {
  const { user, profile } = useAuth();
  const { lang, t } = useI18n();
  const [catalog, setCatalog] = useState<CottonSeries[]>();
  const [error, setError] = useState(false);
  const [today, setToday] = useState(() => marketDate());

  useEffect(() => {
    let active = true;
    function refresh() {
      setToday(marketDate());
      void cottonCatalog().then(({ series }) => {
        if (!active) return;
        setCatalog(series);
        setError(false);
      }).catch(() => {
        if (active) setError(true);
      });
    }
    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') refresh();
    }
    refresh();
    const timer = window.setInterval(refreshWhenVisible, COTTON_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const ranking = catalog && rankDailyCottonPrices(catalog, today);
  const ranks = ranking?.count === 1 ? ['middle'] as const : ['highest', 'middle', 'lowest'] as const;
  const latest = catalog?.find((item) => item.latestDate <= today);
  const hasCurrentData = catalog?.some((item) => isCurrentSeries(item, today));
  const number = (value: number) => value.toLocaleString(locale);
  const date = (value: string) => new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeZone: 'UTC',
  }).format(new Date(value + 'T00:00:00Z'));

  return (
    <div className="page-shell dashboard-workspace">
      <header className="workspace-title">
        <div>
          <h1>{t('dashboard.title')}</h1>
          <p>{profile?.first_name ? t('dashboard.greeting', { name: profile.first_name }) : t('dashboard.subtitle')}</p>
        </div>
        <time dateTime={today}>{date(today)}</time>
      </header>

      <div className="dashboard-grid">
        <section className="market-hero">
          <div className="market-hero-copy">
            <span><Icon name="chart" />{t('dashboard.cotton')}</span>
            <h2>{t('dashboard.heroTitle')}</h2>
            <p>{t('dashboard.heroBody')}</p>
            <Link to="/prices" className="hero-action">{t('dashboard.openForecast')}<Icon name="arrow" /></Link>
          </div>
        </section>

        <section className="market-snapshot" aria-labelledby="snapshot-title">
          <div className="snapshot-heading">
            <span className="tool-icon"><Icon name="market" /></span>
            <h2 id="snapshot-title">{t('dashboard.snapshot')}</h2>
          </div>
          {latest ? (
            <>
              <p className="snapshot-market">{latest.market} · {latest.variety}</p>
              <p className="snapshot-price">₹{number(latest.latestPrice)} <small>{t('dashboard.unit')}</small></p>
              <dl>
                <div><dt>{t('dashboard.observed')}</dt><dd>{date(latest.latestDate)}</dd></div>
                <div><dt>{t('dashboard.forecastStatus')}</dt>
                  <dd><span className={hasCurrentData ? 'data-pill available' : 'data-pill'}>
                    {t(hasCurrentData ? 'dashboard.available' : 'dashboard.historical')}
                  </span></dd>
                </div>
              </dl>
              <Link to="/market" className="detail-link">{t('dashboard.viewMarkets')}<Icon name="arrow" /></Link>
            </>
          ) : <p className="mt-5 text-sm text-ink-muted" role="status">{t(error ? 'dashboard.dataError' : 'common.loading')}</p>}
        </section>
      </div>

      <section className="cotton-rankings" aria-labelledby="cotton-rankings-title">
        <div className="cotton-rankings-heading">
          <div>
            <h2 id="cotton-rankings-title">{t('dashboard.rankingTitle')}</h2>
            {ranking && <p>{t(ranking.date === today ? 'dashboard.rankingToday' : 'dashboard.rankingLatest', {
              date: date(ranking.date), count: number(ranking.count),
            })}</p>}
          </div>
          <Link to="/market" className="detail-link">{t('dashboard.viewMarkets')}<Icon name="arrow" /></Link>
        </div>
        {ranking ? <>
          <div className="cotton-rankings-grid">
            {ranks.map((rank) => {
              const quote = ranking[rank];
              return <article className="cotton-rank" key={rank}>
                <h3>{t(ranking.count === 1 ? 'dashboard.rankSingle' : `dashboard.rank.${rank}`)}</h3>
                <p className="cotton-rank-price">₹{number(quote.latestPrice)} <small>{t('dashboard.unit')}</small></p>
                {quote.observations > 1
                  ? <Link className="detail-link cotton-rank-market" to={`/prices?${new URLSearchParams({ series: cottonSeriesId(quote) })}`}>{quote.market}<Icon name="arrow" /></Link>
                  : <p className="cotton-rank-market">{quote.market}</p>}
                <p className="cotton-rank-detail">{quote.district} · {quote.variety}</p>
              </article>;
            })}
          </div>
          <p className="cotton-rank-note">{t('dashboard.rankingBasis')} {ranking.count % 2 === 0 && t('dashboard.rankingEven')}</p>
        </> : <p className="cotton-rank-note" role="status">
          {t(error ? 'dashboard.dataError' : catalog ? 'dashboard.rankingEmpty' : 'common.loading')}
        </p>}
      </section>

      <section className="workspace-tools" aria-labelledby="tools-title">
        <h2 id="tools-title">{t('dashboard.tools')}</h2>
        <div className="workspace-tool-grid">
          {tools.map(({ to, icon, title, detail }) => (
            <Link className="workspace-tool" key={to} to={to}>
              <span className="tool-icon"><Icon name={icon} /></span>
              <span><strong>{t(title)}</strong><small>{t(detail)}</small></span>
              <Icon name="arrow" />
            </Link>
          ))}
        </div>
      </section>

      <section className="field-callout">
        <span className="tool-icon"><Icon name="field" /></span>
        <div><h2>{t('workspace.field')}</h2><p>{t('dashboard.fieldDetail')}</p></div>
        <Link className="detail-link" to="/field">{t(user ? 'dashboard.openField' : 'dashboard.signInField')}<Icon name="arrow" /></Link>
      </section>
    </div>
  );
}
