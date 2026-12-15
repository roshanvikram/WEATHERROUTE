import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { PageSkeleton } from './components/ui'
import { AppProvider } from './hooks/AppContext'
import AppLayout from './layouts/AppLayout'
import Landing from './pages/Landing'

const Overview = lazy(() => import('./pages/Overview'))
const PlanRoute = lazy(() => import('./pages/PlanRoute'))
const RouteAnalysis = lazy(() => import('./pages/RouteAnalysis'))
const WeatherIntel = lazy(() => import('./pages/WeatherIntel'))
const Analytics = lazy(() => import('./pages/Analytics'))
const History = lazy(() => import('./pages/History'))
const Settings = lazy(() => import('./pages/Settings'))
const RouteCompare = lazy(() => import('./pages/features/RouteCompare'))
const DeparturePlanner = lazy(() => import('./pages/features/DeparturePlanner'))
const PointForecast = lazy(() => import('./pages/features/PointForecast'))
const HazardAlerts = lazy(() => import('./pages/features/HazardAlerts'))
const CheckpointExplorer = lazy(() => import('./pages/features/CheckpointExplorer'))
const LoadAdvisor = lazy(() => import('./pages/features/LoadAdvisor'))
const RiskCalculator = lazy(() => import('./pages/features/RiskCalculator'))
const Thresholds = lazy(() => import('./pages/features/Thresholds'))
const Insights = lazy(() => import('./pages/features/Insights'))
const DataQuality = lazy(() => import('./pages/features/DataQuality'))
const Reports = lazy(() => import('./pages/features/Reports'))

function Guarded({ children }: { children: React.ReactNode }) {
  const loc = useLocation()
  return (
    <ErrorBoundary resetKey={loc.pathname}>
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </ErrorBoundary>
  )
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/app" element={<AppLayout />}>
            <Route index element={<Guarded><Overview /></Guarded>} />
            <Route path="plan" element={<Guarded><PlanRoute /></Guarded>} />
            <Route path="analysis" element={<Guarded><RouteAnalysis /></Guarded>} />
            <Route path="analysis/:tripId" element={<Guarded><RouteAnalysis /></Guarded>} />
            <Route path="weather" element={<Guarded><WeatherIntel /></Guarded>} />
            <Route path="weather/:tripId" element={<Guarded><WeatherIntel /></Guarded>} />
            <Route path="analytics" element={<Guarded><Analytics /></Guarded>} />
            <Route path="history" element={<Guarded><History /></Guarded>} />
            <Route path="settings" element={<Guarded><Settings /></Guarded>} />
            {([['compare', RouteCompare], ['departure', DeparturePlanner], ['alerts', HazardAlerts], ['checkpoints', CheckpointExplorer],
              ['load', LoadAdvisor], ['reports', Reports]] as const).flatMap(([p, C]) => [
              <Route key={p} path={p} element={<Guarded><C /></Guarded>} />,
              <Route key={`${p}-id`} path={`${p}/:tripId`} element={<Guarded><C /></Guarded>} />,
            ])}
            <Route path="forecast" element={<Guarded><PointForecast /></Guarded>} />
            <Route path="calculator" element={<Guarded><RiskCalculator /></Guarded>} />
            <Route path="thresholds" element={<Guarded><Thresholds /></Guarded>} />
            <Route path="insights" element={<Guarded><Insights /></Guarded>} />
            <Route path="data-quality" element={<Guarded><DataQuality /></Guarded>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  )
}
