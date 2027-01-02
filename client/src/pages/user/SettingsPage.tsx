import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Save } from 'lucide-react';
import { apiFetch, apiUrl, getToken } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { LANGUAGES } from '../../i18n/translations';

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const { i18n } = useTranslation();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.defaultCity || 'Bengaluru');
  const [stateName, setStateName] = useState(user?.defaultState || 'Karnataka');
  const [lang, setLang] = useState(i18n.language);
  const [lowThreshold, setLowThreshold] = useState(user?.lowFuelThreshold ?? 20);
  const [critThreshold, setCritThreshold] = useState(user?.criticalFuelThreshold ?? 10);
  const [locationConsent, setLocationConsent] = useState(Boolean(user?.locationConsent));
  const [msg, setMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName,
        phone,
        defaultCity: city,
        defaultState: stateName,
        preferredLanguage: lang,
        lowFuelThreshold: Number(lowThreshold),
        criticalFuelThreshold: Number(critThreshold),
        locationConsent,
      }),
    });
    i18n.changeLanguage(lang);
    localStorage.setItem('fm_lang', lang);
    await refreshUser();
    setMsg('Preferences saved.');
  };

  const exportData = async () => {
    const res = await fetch(apiUrl('/api/auth/export-my-data'), {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fuelmap-my-data.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-[900px] space-y-5 p-4 md:p-6">
      <div className="border-b border-line pb-4">
        <div className="font-mono text-[11px] uppercase tracking-wider text-ink-faint">Account, Privacy &amp; Regionalisation</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Settings</h1>
      </div>

      {msg && <div className="rounded border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">{msg}</div>}

      <form onSubmit={handleSave} className="fm-panel p-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="fm-label">Full name</label>
            <input className="fm-input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <label className="fm-label">Mobile (+91)</label>
            <input className="fm-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <label className="fm-label">Default city</label>
            <input className="fm-input" value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <label className="fm-label">State</label>
            <input className="fm-input" value={stateName} onChange={(e) => setStateName(e.target.value)} />
          </div>
          <div>
            <label className="fm-label">Preferred language</label>
            <select className="fm-input" value={lang} onChange={(e) => setLang(e.target.value)}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.native} — {l.label}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="fm-label">Low alert %</label>
              <input type="number" className="fm-input" value={lowThreshold} onChange={(e) => setLowThreshold(Number(e.target.value))} />
            </div>
            <div>
              <label className="fm-label">Critical %</label>
              <input type="number" className="fm-input" value={critThreshold} onChange={(e) => setCritThreshold(Number(e.target.value))} />
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer pt-1">
          <input type="checkbox" checked={locationConsent} onChange={(e) => setLocationConsent(e.target.checked)} />
          Allow FUELMAP INDIA to use my location for nearby &amp; reachable station recommendations
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <button type="button" onClick={exportData} className="fm-btn-outline text-xs">
            <Download className="h-3.5 w-3.5" /> Export my data (JSON)
          </button>
          <button type="submit" className="fm-btn-primary">
            <Save className="h-4 w-4" /> Save preferences
          </button>
        </div>
      </form>
    </div>
  );
}
