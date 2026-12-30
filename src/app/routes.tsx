import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useMe } from '../data/queries';
import { canSeeUs } from '../data/session';
import { usePref } from '../lib/prefs/usePref';
import Assistant from '../pages/Assistant';
import Fund from '../pages/Fund';
import Funds from '../pages/Funds';
import FundsCalculator from '../pages/FundsCalculator';
import Markets from '../pages/Markets';
import News from '../pages/News';
import NotFound from '../pages/NotFound';
import Portfolio from '../pages/Portfolio';
import Predictions from '../pages/Predictions';
import Profile from '../pages/Profile';
import Stock from '../pages/Stock';
import Stocks from '../pages/Stocks';
import Tracking from '../pages/Tracking';
import Watchlist from '../pages/Watchlist';
import { AuthGate } from './auth/AuthGate';
import { COUNTRY_VISIT_KEY, countryOf } from './country/country';
import { AppShell } from './layout/AppShell';

function hasVisitedCountry(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function markVisitedCountry(key: string): void {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Ignore storage errors (private mode).
  }
}

/**
 * Enforces US route access once `/api/me` is known, and applies the saved `country: 'us'`
 * redirect at most once per tab visit when opened at `/`.
 */
function CountryGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const me = useMe();
  const [prefs, , prefsStatus] = usePref('prefs');
  const navigate = useNavigate();
  const isUs = countryOf(pathname) === 'us';
  const hasUs = canSeeUs(me.data);

  useEffect(() => {
    if (!me.data || prefsStatus === 'loading') return;
    const owner = me.data.account_id ? 'id:' + me.data.account_id : 'name:' + me.data.username;
    const key = COUNTRY_VISIT_KEY + ':' + owner;
    if (hasVisitedCountry(key)) return;
    markVisitedCountry(key);
    if (pathname === '/' && hasUs && prefs.country === 'us') {
      void navigate('/us', { replace: true });
    }
  }, [me.data, prefsStatus, hasUs, prefs.country, pathname, navigate]);

  if (isUs && me.data && !hasUs) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        element={
          <AuthGate>
            <CountryGate>
              <AppShell />
            </CountryGate>
          </AuthGate>
        }
      >
        <Route index element={<Markets />} />
        <Route path="portfolio" element={<Portfolio />} />
        <Route path="stocks" element={<Stocks />} />
        <Route path="stocks/:symbol" element={<Stock />} />
        <Route path="funds" element={<Funds />} />
        <Route path="funds/calculator" element={<FundsCalculator />} />
        <Route path="funds/:code" element={<Fund />} />
        <Route path="news" element={<News />} />
        <Route path="predictions" element={<Predictions />} />
        <Route path="tracking" element={<Tracking />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="assistant/:sessionId" element={<Assistant />} />
        <Route path="watchlist" element={<Watchlist />} />
        <Route path="profile" element={<Profile />} />
        <Route path="us">
          <Route index element={<Markets />} />
          <Route path="stocks" element={<Stocks />} />
          <Route path="stocks/:symbol" element={<Stock />} />
          <Route path="news" element={<News />} />
          <Route path="predictions" element={<Predictions />} />
          <Route path="tracking" element={<Tracking />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="assistant/:sessionId" element={<Assistant />} />
          <Route path="watchlist" element={<Watchlist />} />
          <Route path="funds" element={<Navigate to="/us" replace />} />
          <Route path="funds/*" element={<Navigate to="/us" replace />} />
          <Route path="portfolio" element={<Navigate to="/us" replace />} />
          <Route path="portfolio/*" element={<Navigate to="/us" replace />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
