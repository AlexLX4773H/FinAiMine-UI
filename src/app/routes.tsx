import { Route, Routes } from 'react-router-dom';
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
import { AppShell } from './layout/AppShell';

export function AppRoutes() {
  return (
    <Routes>
      <Route
        element={
          <AuthGate>
            <AppShell />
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
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
