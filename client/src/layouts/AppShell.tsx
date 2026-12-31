import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  MapPin,
  Route,
  Car,
  Receipt,
  AlertTriangle,
  Settings,
  Truck,
  Fuel,
  Headphones,
  ShieldCheck,
  Bell,
  Sun,
  Moon,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Globe,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { AiAssistantDrawer } from '../components/AiAssistantDrawer';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { LANGUAGES } from '../i18n/translations';
import { apiFetch } from '../api/client';
import type { Vehicle } from '../types/models';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const { user, logout, activeVehicleId, setActiveVehicleId } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const { data: vData } = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
    enabled: Boolean(user),
  });

  const { data: nData, refetch: refetchNotifs } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ notifications: { id: string; title: string; message: string; is_read: number; created_at: string }[] }>('/api/admin/notifications/mine'),
    enabled: Boolean(user),
  });

  const vehicles = vData?.vehicles || [];
  const notifs = nData?.notifications || [];
  const unread = notifs.filter((n) => !n.is_read).length;

  const isPortalArea = ['/fleet', '/operator', '/crm', '/admin'].some((p) => location.pathname.startsWith(p));
  const currentPortal = location.pathname.startsWith('/fleet')
    ? 'fleet'
    : location.pathname.startsWith('/operator')
    ? 'operator'
    : location.pathname.startsWith('/crm')
    ? 'crm'
    : location.pathname.startsWith('/admin')
    ? 'admin'
    : 'user';

  const navItems = [
    { to: '/dashboard', label: t('nav.dashboard'), icon: LayoutDashboard, show: true },
    { to: '/map', label: t('nav.map'), icon: MapPin, show: true },
    { to: '/routes', label: t('nav.routes'), icon: Route, show: true },
    { to: '/vehicles', label: t('nav.vehicles'), icon: Car, show: true },
    { to: '/expenses', label: t('nav.expenses'), icon: Receipt, show: true },
    { to: '/emergency', label: t('nav.emergency'), icon: AlertTriangle, show: true },
    { to: '/settings', label: t('nav.settings'), icon: Settings, show: true },
  ];

  const portalItems = [
    { to: '/fleet', label: t('nav.fleet'), icon: Truck, show: user?.role === 'fleet_admin' || user?.role === 'super_admin' },
    { to: '/operator', label: t('nav.operator'), icon: Fuel, show: user?.role === 'station_operator' || user?.role === 'super_admin' },
    { to: '/crm', label: t('nav.crm'), icon: Headphones, show: user?.role === 'crm_agent' || user?.role === 'company_admin' || user?.role === 'super_admin' },
    { to: '/admin', label: t('nav.admin'), icon: ShieldCheck, show: user?.role === 'company_admin' || user?.role === 'super_admin' },
  ].filter((p) => p.show);

  const changeLang = async (code: string) => {
    i18n.changeLanguage(code);
    localStorage.setItem('fm_lang', code);
    if (user) {
      apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: code }),
      }).catch(() => undefined);
    }
  };

  const markRead = async (id: string) => {
    await apiFetch(`/api/admin/notifications/${id}/read`, { method: 'POST' });
    refetchNotifs();
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-canvas text-ink">
      {/* Top Bar */}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-surface-panel px-3 md:px-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink lg:inline-flex"
            aria-label="Toggle sidebar"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
          <Link to="/dashboard" className="flex items-center gap-2.5 shrink-0">
            <BrandMark size={28} />
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight text-navy-900 dark:text-white">
                FUELMAP <span className="font-mono font-medium text-signal">IN</span>
              </div>
              <div className="hidden text-[10px] uppercase tracking-widest text-ink-faint sm:block">
                Mobility Ecosystem
              </div>
            </div>
          </Link>
        </div>

        {/* Vehicle Switcher + Controls */}
        <div className="flex items-center gap-2">
          {vehicles.length > 0 && !isPortalArea && (
            <select
              aria-label="Active vehicle"
              value={activeVehicleId || vehicles[0]?.id || ''}
              onChange={(e) => setActiveVehicleId(e.target.value)}
              className="hidden max-w-[210px] rounded-md border border-line bg-surface-subtle px-2.5 py-1.5 text-xs font-medium text-ink focus:outline-none md:block"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.manufacturer} {v.model} ({v.currentLevelPct}%)
                </option>
              ))}
            </select>
          )}

          <div className="hidden items-center gap-1 rounded-md border border-line bg-surface-panel px-2 py-1 sm:flex">
            <Globe className="h-3.5 w-3.5 text-ink-faint" />
            <select
              aria-label="Language"
              value={i18n.language}
              onChange={(e) => changeLang(e.target.value)}
              className="bg-transparent text-xs font-medium text-ink focus:outline-none"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="text-navy-900">
                  {l.native}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-md border border-line p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink"
            aria-label="Toggle theme"
          >
            {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              className="relative rounded-md border border-line p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-md border border-line-strong bg-surface-panel shadow-xl z-50">
                <div className="flex items-center justify-between border-b border-line px-3 py-2 text-xs font-semibold">
                  <span>Notifications</span>
                  <button onClick={() => setNotifOpen(false)} className="text-ink-faint hover:text-ink">
                    Close
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-line">
                  {notifs.length === 0 ? (
                    <div className="p-4 text-xs text-ink-faint">No notifications.</div>
                  ) : (
                    notifs.map((n) => (
                      <div key={n.id} className={`p-3 text-xs ${n.is_read ? 'opacity-65' : 'bg-signal-soft/40 dark:bg-navy-800/60'}`}>
                        <div className="font-semibold text-ink">{n.title}</div>
                        <div className="mt-0.5 text-ink-muted">{n.message}</div>
                        {!n.is_read && (
                          <button onClick={() => markRead(n.id)} className="mt-1.5 font-mono text-[10px] uppercase text-signal hover:underline">
                            Mark read
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="hidden items-center gap-2 border-l border-line pl-2.5 sm:flex">
            <div className="text-right leading-tight">
              <div className="text-xs font-semibold text-ink">{user?.fullName}</div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                {user?.role.replace('_', ' ')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="rounded-md border border-line p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40"
              title={t('nav.logout')}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Honest demo dataset bar */}
      <div className="no-print border-b border-line bg-navy-900 px-3 py-1 text-center font-mono text-[10px] uppercase tracking-wider text-slate-200 dark:bg-navy-950">
        {t('common.demoData')}
      </div>

      {/* Body with Sidebar */}
      <div className="flex flex-1 min-h-0">
        <aside
          className={`no-print hidden shrink-0 flex-col border-r border-line bg-surface-panel transition-all md:flex ${
            collapsed ? 'w-[60px]' : 'w-56'
          }`}
        >
          <nav className="flex-1 space-y-0.5 p-2">
            {!collapsed && (
              <div className="px-2.5 pb-1 pt-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint">
                Vehicle Owner
              </div>
            )}
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-navy-900 text-white dark:bg-signal dark:text-white'
                        : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                    }`
                  }
                  title={collapsed ? item.label : undefined}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}

            {portalItems.length > 0 && (
              <>
                {!collapsed && (
                  <div className="px-2.5 pb-1 pt-5 font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-faint">
                    Connected Portals
                  </div>
                )}
                <div className="my-2 border-t border-line" />
                {portalItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-navy-900 text-white dark:bg-signal dark:text-white'
                            : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                        }`
                      }
                      title={collapsed ? item.label : undefined}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </>
            )}
          </nav>

          <div className="border-t border-line p-2 md:hidden">
            <button onClick={logout} className="fm-btn-outline w-full text-xs">
              {t('nav.logout')}
            </button>
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-x-hidden pb-20 md:pb-8">{children}</main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-line bg-surface-panel py-1.5 md:hidden">
        {[
          { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
          { to: '/map', label: 'Map', icon: MapPin },
          { to: '/routes', label: 'Routes', icon: Route },
          { to: '/vehicles', label: 'Garage', icon: Car },
          { to: '/emergency', label: 'SOS', icon: AlertTriangle },
        ].map((m) => {
          const Icon = m.icon;
          return (
            <NavLink
              key={m.to}
              to={m.to}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-medium ${
                  isActive ? 'text-navy-900 dark:text-signal' : 'text-ink-faint'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{m.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <AiAssistantDrawer portal={currentPortal} />
    </div>
  );
}
