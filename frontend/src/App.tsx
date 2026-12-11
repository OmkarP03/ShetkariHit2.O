import { lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/i18n';
import { supabaseConfigError } from '@/services/supabase';
import AppShell from '@/layouts/AppShell';
import Home from '@/pages/Home';
import Splash from '@/components/Splash';
import SetupNeeded from '@/components/SetupNeeded';
import LanguageToggle from '@/components/LanguageToggle';
import Icon from '@/components/WorkspaceIcon';

const Welcome = lazy(() => import('@/pages/Welcome'));
const Login = lazy(() => import('@/pages/Login'));
const Signup = lazy(() => import('@/pages/Signup'));
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const PricePrediction = lazy(() => import('@/pages/PricePrediction'));
const MarketPrices = lazy(() => import('@/pages/MarketPrices'));
const MarketComparison = lazy(() => import('@/pages/MarketComparison'));
const MarketCharts = lazy(() => import('@/pages/MarketCharts'));
const CottonMarketplace = lazy(() => import('@/pages/CottonMarketplace'));
const CottonTradeDesk = lazy(() => import('@/pages/CottonTradeDesk'));
const Weather = lazy(() => import('@/pages/Weather'));
const Schemes = lazy(() => import('@/pages/Schemes'));
const Account = lazy(() => import('@/pages/Account'));
const MyField = lazy(() => import('@/pages/MyField'));
const Ask = lazy(() => import('@/pages/Ask'));
const AdvisorScreen = lazy(() => import('@/pages/AdvisorScreen'));
const CropAdvisory = lazy(() => import('@/pages/CropAdvisory'));
const AIRecommendation = lazy(() => import('@/pages/AIRecommendation'));
const SetupFarm = lazy(() => import('@/pages/SetupFarm'));
const AddPlot = lazy(() => import('@/pages/AddPlot'));

function Private({ children }: { children: JSX.Element }) {
  const { session, ready } = useAuth();
  const { pathname } = useLocation();
  if (!ready) return <Splash />;
  return session ? children : <Navigate to="/login" state={{ from: pathname }} replace />;
}

function AuthPage({ children }: { children: JSX.Element }) {
  const { session, ready } = useAuth();
  const { state } = useLocation();
  if (!ready) return <Splash />;
  if (supabaseConfigError) return <AuthLayout><SetupNeeded reason={supabaseConfigError} /></AuthLayout>;
  const next = typeof state?.from === 'string' && /^\/(account|field|crop|advisor|advisory|ask|setup|marketplace)(\/|$)/.test(state.from)
    ? state.from : '/today';
  return session ? <Navigate to={next} replace /> : <AuthLayout>{children}</AuthLayout>;
}

function AuthLayout({ children }: { children: JSX.Element }) {
  const { t } = useI18n();
  return (
    <div className="auth-workspace">
      <div className="auth-photo" aria-hidden="true" />
      <div className="auth-panel">
        <header className="auth-bar">
          <Link to="/today" className="workspace-brand"><span><Icon name="leaf" /></span><strong>{t('app.name')}</strong></Link>
          <LanguageToggle />
        </header>
        <main className="auth-surface">{children}</main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<Splash />}>
    <Routes>
      <Route path="/welcome" element={<Welcome />} />
      <Route path="/login" element={<AuthPage><Login /></AuthPage>} />
      <Route path="/signup" element={<AuthPage><Signup /></AuthPage>} />
      <Route path="/forgot-password" element={<AuthPage><ForgotPassword /></AuthPage>} />
      <Route path="/reset-password" element={
        <AuthLayout>{supabaseConfigError ? <SetupNeeded reason={supabaseConfigError} /> : <ResetPassword />}</AuthLayout>
      } />

      <Route element={<AppShell />}>
        <Route path="/today" element={<Home />} />
        <Route path="/prices" element={<PricePrediction />} />
        <Route path="/market" element={<MarketPrices />} />
        <Route path="/market/compare" element={<MarketComparison />} />
        <Route path="/market/charts" element={<MarketCharts />} />
        <Route path="/marketplace" element={<CottonMarketplace />} />
        <Route path="/marketplace/desk" element={<Private><CottonTradeDesk /></Private>} />
        <Route path="/weather" element={<Weather />} />
        <Route path="/schemes" element={<Schemes />} />
        <Route path="/account" element={<Private><Account /></Private>} />
        <Route path="/field" element={<Private><MyField /></Private>} />
        <Route path="/field/:plotId" element={<Private><MyField /></Private>} />
        <Route path="/ask" element={<Private><Ask /></Private>} />
        <Route path="/advisor" element={<AdvisorScreen />} />
        <Route path="/crop" element={<Private><CropAdvisory /></Private>} />
        <Route path="/advisory" element={<Private><CropAdvisory /></Private>} />
        <Route path="/advisory/:advisoryId" element={<Private><AIRecommendation /></Private>} />
        <Route path="/setup/farm" element={<Private><SetupFarm /></Private>} />
        <Route path="/setup/plot" element={<Private><AddPlot /></Private>} />
      </Route>

      <Route path="*" element={<Navigate to="/today" replace />} />
    </Routes>
    </Suspense>
  );
}
