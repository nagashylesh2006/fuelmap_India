import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BrandMark } from '../../components/BrandMark';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../api/client';
import { LANGUAGES } from '../../i18n/translations';
import { ArrowRight, MapPin, Shield, Truck, Headphones, Fuel } from 'lucide-react';

const DEMO_ACCOUNTS = [
  { label: 'Vehicle Owner', email: 'owner@fuelmap.in', role: 'User Portal', icon: MapPin },
  { label: 'Fleet Admin', email: 'fleet@fuelmap.in', role: 'Deccan Logistics', icon: Truck },
  { label: 'Station Operator', email: 'operator@fuelmap.in', role: 'IndianOil West', icon: Fuel },
  { label: 'CRM Agent', email: 'crm@fuelmap.in', role: 'Support Desk', icon: Headphones },
  { label: 'Super Admin', email: 'admin@fuelmap.in', role: 'Platform Admin', icon: Shield },
];

export function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState('owner@fuelmap.in');
  const [password, setPassword] = useState('FuelMap@2026');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'vehicle_owner' | 'fleet_admin' | 'station_operator'>('vehicle_owner');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [city, setCity] = useState('Bengaluru');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const redirectForRole = (r: string) => {
    if (r === 'fleet_admin') return '/fleet';
    if (r === 'station_operator') return '/operator';
    if (r === 'crm_agent') return '/crm';
    if (r === 'company_admin' || r === 'super_admin') return '/admin';
    return '/dashboard';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        const u = await login(email, password);
        navigate(redirectForRole(u.role));
      } else if (mode === 'register') {
        const u = await register({ email, password, fullName, phone, role, preferredLanguage, defaultCity: city });
        navigate(redirectForRole(u.role));
      } else {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setMsg(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-surface-canvas">
      {/* Left Structural Navy Column — Editorial Infrastructure Positioning */}
      <div className="relative flex flex-col justify-between bg-navy-900 px-8 py-10 text-white lg:col-span-5 xl:col-span-5 border-r border-navy-800">
        <div>
          <div className="flex items-center gap-3">
            <BrandMark size={34} />
            <div>
              <div className="text-base font-bold tracking-tight">
                FUELMAP <span className="font-mono text-signal">INDIA</span>
              </div>
              <div className="font-mono text-[10px] uppercase tracking-widest text-slate-400">
                National Mobility &amp; Fuel Index
              </div>
            </div>
          </div>

          <h1 className="mt-12 text-3xl font-semibold leading-tight tracking-tight text-white xl:text-4xl">
            Verified station discovery and range intelligence across India.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
            One unified operational workspace for Petrol, Diesel, EV Charging, CNG, and Hydrogen vehicles — connecting drivers, fleets, station operators, support teams, and administrators.
          </p>

          <div className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-navy-700 bg-navy-700">
            {[
              { k: '5', v: 'Fuel categories supported' },
              { k: '8', v: 'Indian languages + voice' },
              { k: '5', v: 'Role-gated portals' },
              { k: 'NH / City', v: 'OSRM road-route engine' },
            ].map((item) => (
              <div key={item.v} className="bg-navy-900 p-4">
                <div className="font-mono text-xl font-semibold text-signal">{item.k}</div>
                <div className="mt-1 text-xs text-slate-300">{item.v}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 border-t border-navy-800 pt-5 text-[11px] leading-relaxed text-slate-400">
          <div className="font-mono uppercase tracking-wider text-slate-300">Data Honesty Standard</div>
          Availability, prices, and route estimates always disclose verification source and freshness timestamps. Demo records are explicitly marked.
        </div>
      </div>

      {/* Right Auth Column */}
      <div className="flex flex-col items-center justify-center px-6 py-10 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-6 border-b border-line">
            {(['login', 'register', 'forgot'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                  setMsg(null);
                }}
                className={`-mb-px border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                  mode === m
                    ? 'border-navy-900 text-navy-900 dark:border-signal dark:text-white'
                    : 'border-transparent text-ink-faint hover:text-ink'
                }`}
              >
                {m === 'login' ? 'Sign in' : m === 'register' ? 'Create account' : 'Recover password'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="fm-panel p-6 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="fm-label">Full name</label>
                  <input className="fm-input" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Arjun Subramanian" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="fm-label">Mobile (+91)</label>
                    <input className="fm-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98401 00000" />
                  </div>
                  <div>
                    <label className="fm-label">City</label>
                    <input className="fm-input" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bengaluru" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="fm-label">Account type</label>
                    <select className="fm-input" value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
                      <option value="vehicle_owner">Vehicle Owner</option>
                      <option value="fleet_admin">Fleet Manager</option>
                      <option value="station_operator">Station Operator</option>
                    </select>
                  </div>
                  <div>
                    <label className="fm-label">Language</label>
                    <select className="fm-input" value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value)}>
                      {LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.native} ({l.label})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="fm-label">Email address</label>
              <input type="email" className="fm-input" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@domain.in" />
            </div>

            {mode !== 'forgot' && (
              <div>
                <label className="fm-label">Password</label>
                <input type="password" className="fm-input" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              </div>
            )}

            {error && (
              <div className="rounded-md border border-red-600/30 bg-red-600/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {msg && (
              <div className="rounded-md border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                {msg}
              </div>
            )}

            <button type="submit" disabled={busy} className="fm-btn-primary w-full py-2.5">
              <span>
                {busy
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Sign in to workspace'
                  : mode === 'register'
                  ? 'Create account'
                  : 'Send reset instructions'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Portal Demo Switcher */}
          {mode === 'login' && (
            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                  Demo Accounts (Password: FuelMap@2026)
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((d) => {
                  const Icon = d.icon;
                  const active = email === d.email;
                  return (
                    <button
                      key={d.email}
                      type="button"
                      onClick={() => {
                        setEmail(d.email);
                        setPassword('FuelMap@2026');
                      }}
                      className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors ${
                        active
                          ? 'border-navy-900 bg-navy-900/5 dark:border-signal dark:bg-signal/10'
                          : 'border-line bg-surface-panel hover:bg-surface-subtle'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 text-ink-muted shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-ink">{d.label}</div>
                        <div className="truncate font-mono text-[10px] text-ink-faint">{d.role}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
