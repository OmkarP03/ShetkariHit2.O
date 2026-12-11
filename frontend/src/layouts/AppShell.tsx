import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import LanguageToggle from '@/components/LanguageToggle';
import Icon from '@/components/WorkspaceIcon';

const tabs = [
  { to: '/today', label: 'nav.home', icon: 'home' },
  { to: '/prices', label: 'nav.prices', icon: 'chart' },
  { to: '/market', label: 'workspace.market', icon: 'market' },
  { to: '/advisor', label: 'farmAdvisor.title', icon: 'chat' },
  { to: '/weather', label: 'workspace.weather', icon: 'weather' },
  { to: '/schemes', label: 'nav.schemes', icon: 'scheme' },
] as const;

export default function AppShell() {
  const { t } = useI18n();
  const { user } = useAuth();

  return (
    <div className="farm-workspace">
      <a className="skip-link" href="#main-content">{t('workspace.skip')}</a>
      <aside className="workspace-sidebar">
        <Link className="workspace-brand" to="/today">
          <span><Icon name="leaf" /></span>
          <strong>{t('app.name')}</strong>
        </Link>
        <nav aria-label={t('workspace.navigation')}>
          {tabs.map(({ to, label, icon }) => (
            <NavLink key={to} to={to} end={to === '/market'}><Icon name={icon} /><span>{t(label)}</span></NavLink>
          ))}
          {user && <NavLink className="workspace-field-link" to="/field"><Icon name="field" /><span>{t('workspace.field')}</span></NavLink>}
        </nav>
        <nav className="workspace-market-tools" aria-label={t('compare.toolsNav')}>
          <NavLink to="/market/compare"><Icon name="chart" /><span>{t('compare.title')}</span></NavLink>
          <NavLink to="/market/charts"><Icon name="chart" /><span>{t('charts.title')}</span></NavLink>
          <NavLink to="/marketplace"><Icon name="market" /><span>{t('trade.title')}</span></NavLink>
        </nav>
        <div className="workspace-region"><Icon name="pin" />{t('workspace.region')}</div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-bar">
          <Link to="/today" className="workspace-brand workspace-mobile-brand">
            <span><Icon name="leaf" /></span><strong>{t('app.name')}</strong>
          </Link>
          <span className="workspace-location"><Icon name="pin" />{t('workspace.region')}</span>
          <div className="workspace-profile">
            <LanguageToggle />
            <Link className="workspace-account" to={user ? '/account' : '/login'} aria-label={t(user ? 'nav.account' : 'welcome.login')}>
              <Icon name="user" /><span>{t(user ? 'nav.account' : 'welcome.login')}</span>
            </Link>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="workspace-outlet">
          <Suspense fallback={<p role="status" className="pt-6">{t('common.loading')}</p>}><Outlet /></Suspense>
        </main>
      </div>
    </div>
  );
}
