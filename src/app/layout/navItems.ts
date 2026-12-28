import { BriefcaseBusiness, Calculator, CandlestickChart, LayoutDashboard, ListPlus, Newspaper, PieChart, Sparkles, Star, TrendingUp, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  /** The name where there is little room: the phone's bottom bar. */
  short?: string;
  Icon: LucideIcon;
  /** The root route must match exactly, or it would be active on every page. */
  end?: boolean;
}

export const MARKETS: NavItem = { to: '/', label: 'Markets', Icon: LayoutDashboard, end: true };
export const STOCKS: NavItem = { to: '/stocks', label: 'Stocks', Icon: CandlestickChart };
export const FUNDS: NavItem = { to: '/funds', label: 'Funds', Icon: PieChart };
export const FUNDS_CALCULATOR: NavItem = { to: '/funds/calculator', label: 'Funds Calculator', Icon: Calculator };
export const NEWS: NavItem = { to: '/news', label: 'News', Icon: Newspaper };
export const PREDICTIONS: NavItem = { to: '/predictions', label: 'Predictions', Icon: TrendingUp };
export const PORTFOLIO: NavItem = { to: '/portfolio', label: 'My Portfolio', short: 'Portfolio', Icon: BriefcaseBusiness };
export const TRACKING: NavItem = { to: '/tracking', label: 'Tracking', Icon: ListPlus };
export const WATCHLIST: NavItem = { to: '/watchlist', label: 'Watchlist', Icon: Star };
export const ASSISTANT: NavItem = { to: '/assistant', label: 'Assistant', Icon: Sparkles };

export const NAV_ICON_SIZE = 18;
export const NAV_ICON_STROKE = 1.5;
