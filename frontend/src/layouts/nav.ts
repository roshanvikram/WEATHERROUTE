import {
  Activity, BarChart3, BellRing, BrainCircuit, Calculator, CalendarClock, CalendarSearch, CloudHail, CloudSun, Columns3, FileDown, Gauge,
  History, Layers, LayoutDashboard, Map, MapPin, Microscope, Route, Scale, ScanSearch, ShieldAlert, ShieldCheck, Table2, Wind,
  type LucideIcon,
} from 'lucide-react'
import { AGENT_META, AGENT_ORDER } from '../pages/ai/agents'

export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; trip?: boolean; hint: string }
export interface NavGroup { title: string; items: NavItem[] }

/** Every product feature (plus Settings), grouped. `trip` items open on the last analysed trip. */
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
    { to: '/app/history', label: 'Trip History', icon: History, hint: 'Saved analyses' },
    { to: '/app/reports', label: 'Reports & Export', icon: FileDown, trip: true, hint: 'Print, CSV, JSON' },
  ] },
  { title: 'Deep Learning', items: [
    { to: '/app/dl/nowcast', label: 'Neural Wind Nowcast', icon: Wind, hint: 'Ensemble 1–12 h wind forecast' },
    { to: '/app/dl/gust', label: 'Gust Estimator', icon: Activity, hint: 'Neural vs forecast gusts' },
    { to: '/app/dl/outlook', label: 'Neural Risk Outlook', icon: Gauge, hint: 'Level probabilities, +6 h' },
    { to: '/app/dl/hazard', label: 'Hazard Probability', icon: ShieldAlert, hint: 'MODERATE+ within 12 h' },
    { to: '/app/dl/anomaly', label: 'Anomaly Detector', icon: ScanSearch, hint: 'Autoencoder flags unusual hours' },
    { to: '/app/dl/regimes', label: 'Weather Regimes', icon: Layers, hint: 'Latent space + clustering' },
    { to: '/app/dl/precip', label: 'Precip-Type Classifier', icon: CloudHail, hint: 'Rain vs snow vs none' },
    { to: '/app/dl/explain', label: 'Explainable AI', icon: Microscope, hint: 'Saliency of the hazard net' },
    { to: '/app/dl/analogs', label: 'Analog Days', icon: CalendarSearch, hint: 'Similar past days' },
    { to: '/app/dl/lab', label: 'Model Lab', icon: BrainCircuit, hint: 'Architectures, curves, skill' },
  ] },
  { title: 'AI Agents', items: AGENT_ORDER.map((k) => ({
    to: `/app/ai/${k}`, label: AGENT_META[k].label, icon: AGENT_META[k].icon, hint: AGENT_META[k].hint,
    trip: ['briefing', 'hazard_explainer', 'what_if', 'driver_alert', 'decision_memo', 'live_recheck'].includes(k),
  })) },
]
export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items)
