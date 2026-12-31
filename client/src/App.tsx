import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppShell } from './layouts/AppShell';
import { LoginPage } from './pages/auth/LoginPage';
import { DashboardPage } from './pages/user/DashboardPage';
import { MapFinderPage } from './pages/user/MapFinderPage';
import { RoutePlannerPage } from './pages/user/RoutePlannerPage';
import { VehiclesPage } from './pages/user/VehiclesPage';
import { ExpensesPage } from './pages/user/ExpensesPage';
import { EmergencyPage } from './pages/user/EmergencyPage';
import { SettingsPage } from './pages/user/SettingsPage';
import { FleetPortalPage } from './pages/fleet/FleetPortalPage';
import { OperatorPortalPage } from './pages/operator/OperatorPortalPage';
import { CrmPortalPage } from './pages/crm/CrmPortalPage';
import { AdminPortalPage } from './pages/admin/AdminPortalPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 25_000, retry: 1 },
  },
});

function Protected({
  children,
  roles,
}: {
  children: React.ReactNode;
  roles?: string[];
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-canvas font-mono text-xs uppercase tracking-wider text-ink-faint">
        Loading FUELMAP INDIA...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <AppShell>
        <div className="mx-auto max-w-lg p-10 text-center">
          <h1 className="text-lg font-semibold text-ink">Access Restricted</h1>
          <p className="mt-2 text-sm text-ink-muted">
            Your current role (<span className="font-mono">{user.role}</span>) does not have permission to access this portal.
          </p>
        </div>
      </AppShell>
    );
  }
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/dashboard" element={<Protected><DashboardPage /></Protected>} />
              <Route path="/map" element={<Protected><MapFinderPage /></Protected>} />
              <Route path="/routes" element={<Protected><RoutePlannerPage /></Protected>} />
              <Route path="/vehicles" element={<Protected><VehiclesPage /></Protected>} />
              <Route path="/expenses" element={<Protected><ExpensesPage /></Protected>} />
              <Route path="/emergency" element={<Protected><EmergencyPage /></Protected>} />
              <Route path="/settings" element={<Protected><SettingsPage /></Protected>} />
              <Route
                path="/fleet"
                element={<Protected roles={['fleet_admin', 'super_admin']}><FleetPortalPage /></Protected>}
              />
              <Route
                path="/operator"
                element={<Protected roles={['station_operator', 'super_admin']}><OperatorPortalPage /></Protected>}
              />
              <Route
                path="/crm"
                element={<Protected roles={['crm_agent', 'company_admin', 'super_admin']}><CrmPortalPage /></Protected>}
              />
              <Route
                path="/admin"
                element={<Protected roles={['company_admin', 'super_admin']}><AdminPortalPage /></Protected>}
              />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
