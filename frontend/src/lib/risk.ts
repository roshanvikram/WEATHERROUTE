import { AlertOctagon, AlertTriangle, CheckCircle2, CircleHelp, OctagonX, ShieldAlert, type LucideIcon } from 'lucide-react'
import type { RiskLabel, RouteStatus } from './types'

export interface RiskStyle { label: string; color: string; text: string; bg: string; ring: string; icon: LucideIcon; short: string }

export const RISK: Record<RiskLabel | 'UNKNOWN', RiskStyle> = {
  LOW: { label: 'Low', short: 'LOW', color: '#0aac23', text: 'text-[#067a18]', bg: 'bg-[#e8f7eb]', ring: 'ring-[#0aac23]/25', icon: CheckCircle2 },
  MODERATE: { label: 'Moderate', short: 'MOD', color: '#fbb315', text: 'text-[#8a5a00]', bg: 'bg-[#fff6dd]', ring: 'ring-[#fbb315]/40', icon: AlertTriangle },
  HIGH: { label: 'High', short: 'HIGH', color: '#f18a59', text: 'text-[#a24614]', bg: 'bg-[#fdeee6]', ring: 'ring-[#f18a59]/40', icon: ShieldAlert },
  SEVERE: { label: 'Severe', short: 'SEV', color: '#dc3c3d', text: 'text-[#b02021]', bg: 'bg-[#fdeaea]', ring: 'ring-[#dc3c3d]/30', icon: AlertOctagon },
  'NO TRAVEL': { label: 'No travel', short: 'STOP', color: '#7a1426', text: 'text-white', bg: 'bg-[#7a1426]', ring: 'ring-[#7a1426]/40', icon: OctagonX },
  UNKNOWN: { label: 'No data', short: 'N/A', color: '#9aa4b5', text: 'text-[#55627a]', bg: 'bg-[#eef1f5]', ring: 'ring-[#9aa4b5]/30', icon: CircleHelp },
}

export const LEVELS: RiskLabel[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL']
export const levelToLabel = (n: number | null | undefined): RiskLabel | 'UNKNOWN' => (n ? LEVELS[n - 1] : 'UNKNOWN')
export const riskStyle = (l: RiskLabel | null | undefined) => RISK[l ?? 'UNKNOWN']

export const ROUTE_COLORS = ['#257de0', '#f47230', '#00b894']
export const routeColor = (index: number) => ROUTE_COLORS[index % ROUTE_COLORS.length]
export const routeLetter = (index: number) => String.fromCharCode(65 + index)

export const STATUS: Record<RouteStatus, { label: string; tone: string; description: string }> = {
  SAFE: { label: 'Safe', tone: 'bg-[#e8f7eb] text-[#067a18]', description: 'No NO TRAVEL conditions on this route.' },
  UNVERIFIED: { label: 'Unverified', tone: 'bg-[#eef1f5] text-[#55627a]', description: 'Part of the route has no forecast data.' },
  UNSAFE: { label: 'Unsafe', tone: 'bg-[#7a1426] text-white', description: 'Contains at least one NO TRAVEL checkpoint.' },
}
