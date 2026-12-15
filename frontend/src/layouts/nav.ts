import {
  BarChart3, BellRing, Calculator, CalendarClock, CloudSun, Columns3, Database, FileDown, History, LayoutDashboard, Map,
  MapPin, Route, Scale, ShieldCheck, Sparkles, Table2, type LucideIcon,
} from 'lucide-react'

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; trip?: boolean; hint: string }
export interface NavGroup { title: string; items: NavItem[] }

/** The 16 product features (plus Settings), grouped. `trip` items open on the last analysed trip. */
export const NAV_GROUPS: NavGroup[] = [
  { title: 'Plan', items: [
    { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true, hint: 'Recent analyses at a glance' },
    { to: '/app/plan', label: 'Plan a Route', icon: Map, hint: 'Run a new analysis' },
    { to: '/app/analysis', label: 'Route Analysis', icon: Route, trip: true, hint: 'Recommendation, map and checkpoints' },
    { to: '/app/compare', label: 'Route Compare', icon: Columns3, trip: true, hint: 'Alternatives side by side' },
    { to: '/app/departure', label: 'Departure Planner', icon: CalendarClock, trip: true, hint: 'Risk if you leave later' },
  ] },
  { title: 'Weather', items: [
    { to: '/app/weather', label: 'Weather Intelligence', icon: CloudSun, trip: true, hint: '48 h timeline on the map' },
    { to: '/app/forecast', label: 'Point Forecast', icon: MapPin, hint: 'Live forecast for any place' },
    { to: '/app/alerts', label: 'Hazard Alerts', icon: BellRing, trip: true, hint: 'Every MODERATE+ checkpoint' },
    { to: '/app/checkpoints', label: 'Checkpoint Explorer', icon: Table2, trip: true, hint: 'Search, sort, export' },
  ] },
  { title: 'Safety', items: [
    { to: '/app/load', label: 'Load Advisor', icon: Scale, trip: true, hint: 'Max safe load per route' },
    { to: '/app/calculator', label: 'Risk Calculator', icon: Calculator, hint: 'Rate any conditions live' },
    { to: '/app/thresholds', label: 'Safety Thresholds', icon: ShieldCheck, hint: 'The exact rules' },
  ] },
  { title: 'Insights', items: [
    { to: '/app/analytics', label: 'Analytics', icon: BarChart3, hint: 'Usage across analyses' },
    { to: '/app/insights', label: 'Historical Insights', icon: Sparkles, hint: 'Bundled dataset findings' },
    { to: '/app/data-quality', label: 'Data Quality', icon: Database, hint: 'Dataset audit' },
    { to: '/app/history', label: 'Trip History', icon: History, hint: 'Saved analyses' },
    { to: '/app/reports', label: 'Reports & Export', icon: FileDown, trip: true, hint: 'Print, CSV, JSON' },
  ] },
]
export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items)
