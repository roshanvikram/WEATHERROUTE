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
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  )
}
