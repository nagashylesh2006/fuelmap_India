import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getToken, setToken } from '../api/client';
import i18n from '../i18n/translations';

export interface AuthUser {
  id: string;
  email: string;
  phone?: string | null;
  fullName: string;
  role: 'super_admin' | 'company_admin' | 'crm_agent' | 'station_operator' | 'fleet_admin' | 'vehicle_owner';
  roleName?: string;
  fleetOrgId?: string | null;
  operatorId?: string | null;
  preferredLanguage?: string;
  themeMode?: 'light' | 'dark';
  locationConsent?: boolean;
  defaultCity?: string;
  defaultState?: string;
  defaultLat?: number;
  defaultLng?: number;
  lowFuelThreshold?: number;
  criticalFuelThreshold?: number;
  isEmailVerified?: boolean;
  isPhoneVerified?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  activeVehicleId: string | null;
  setActiveVehicleId: (id: string | null) => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: Record<string, unknown>) => Promise<AuthUser>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeVehicleId, setActiveVehicleId] = useState<string | null>(() => localStorage.getItem('fm_active_vehicle'));

  const persistActiveVehicle = (id: string | null) => {
    setActiveVehicleId(id);
    if (id) localStorage.setItem('fm_active_vehicle', id);
    else localStorage.removeItem('fm_active_vehicle');
  };

  const refreshUser = async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(res.user);
      if (res.user.preferredLanguage) {
        i18n.changeLanguage(res.user.preferredLanguage);
        localStorage.setItem('fm_lang', res.user.preferredLanguage);
      }
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(res.token);
    setUser(res.user);
    if (res.user.preferredLanguage) {
      i18n.changeLanguage(res.user.preferredLanguage);
      localStorage.setItem('fm_lang', res.user.preferredLanguage);
    }
    return res.user;
  };

  const register = async (payload: Record<string, unknown>) => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    persistActiveVehicle(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, activeVehicleId, setActiveVehicleId: persistActiveVehicle, login, register, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
