import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { MapPinOff } from 'lucide-react';
import { ButtonLink, EmptyState, LoadingState } from './components/ui';
import { AppShell } from './layouts/AppShell';
import { DashboardPage } from './pages/DashboardPage';
import { LandingPage } from './pages/LandingPage';
import { browserMode } from './services/mode';
import { navigation } from './navigation';

const EvaluationPage = lazy(() => browserMode ? import('./pages/BrowserEvaluationPage') : import('./pages/EvaluationPage'));
const SettingsPage = lazy(() => browserMode ? import('./pages/BrowserSettingsPage') : import('./pages/SettingsPage'));
const SimulatorPage = lazy(() => import('./pages/SimulatorPage'));
const AnalyticsPage = lazy(() => import('./pages/HistoryAnalyticsPages').then((pages) => ({ default: pages.AnalyticsPage })));
const HistoryPage = lazy(() => import('./pages/HistoryAnalyticsPages').then((pages) => ({ default: pages.HistoryPage })));
const LiveMonitoringPage = lazy(() => browserMode ? import('./pages/BrowserMonitoringPage') : import('./pages/LiveMonitoringPage'));

function RouteEffects() {
  const { pathname } = useLocation();

  useEffect(() => {
    const page = navigation.find(({ to }) => to === pathname);
    document.title = page ? page.label + ' | DriveSense AI' : 'DriveSense AI | Driver Monitoring for Electric Mobility';
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return <BrowserRouter>
    <RouteEffects />
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route element={<AppShell />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/monitor" element={<Suspense fallback={<LoadingState label="Loading the monitoring cockpit…" />}><LiveMonitoringPage /></Suspense>} />
        <Route path="/analytics" element={<Suspense fallback={<LoadingState label="Loading analytics…" />}><AnalyticsPage /></Suspense>} />
        <Route path="/simulator" element={<Suspense fallback={<LoadingState label="Loading simulator…" />}><SimulatorPage /></Suspense>} />
        <Route path="/history" element={<Suspense fallback={<LoadingState label="Loading history…" />}><HistoryPage /></Suspense>} />
        <Route path="/evaluation" element={<Suspense fallback={<LoadingState label="Loading evaluation…" />}><EvaluationPage /></Suspense>} />
        <Route path="/settings" element={<Suspense fallback={<LoadingState label="Loading settings workspace…" />}><SettingsPage /></Suspense>} />
        <Route path="*" element={<EmptyState icon={MapPinOff} title="Page not found" description="Choose a destination in the workspace navigation."><ButtonLink to="/dashboard">Go to dashboard</ButtonLink></EmptyState>} />
      </Route>
    </Routes>
  </BrowserRouter>;
}
