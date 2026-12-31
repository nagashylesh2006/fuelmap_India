export interface Vehicle {
  id: string;
  registrationNumber: string | null;
  manufacturer: string;
  model: string;
  vehicleCategory: string;
  fuelType: 'petrol' | 'diesel' | 'ev' | 'cng' | 'hydrogen';
  tankOrBatteryCapacity: number;
  capacityUnit: 'L' | 'kWh' | 'kg';
  avgEfficiency: number;
  manufacturingYear: number | null;
  currentLevelPct: number;
  estimatedRangeKm: number;
  fullRangeKm: number;
  statusBand: string;
  statusLabel: string;
  alertThresholdLow: number;
  alertThresholdCritical: number;
  preferredEvConnector: string | null;
  lastReadingSource: string;
  lastReadingAt: string;
  odometerKm: number;
  isDemo: boolean;
}

export interface FuelStation {
  id: string;
  operatorId: string | null;
  dataSourceName: string | null;
  name: string;
  brand: string;
  address: string;
  city: string;
  district: string;
  state: string;
  pinCode: string | null;
  highwayRef: string | null;
  latitude: number;
  longitude: number;
  operatingHours: string;
  isOpen24x7: boolean;
  contactPhone: string | null;
  facilities: string[];
  ratingAvg: number;
  ratingCount: number;
  availabilityStatus: 'available' | 'limited' | 'unavailable' | 'unknown';
  verificationStatus: 'verified_live' | 'recently_confirmed' | 'operator_reported' | 'user_reported' | 'stale' | 'unverified';
  confidenceScore: number;
  lastVerifiedAt: string | null;
  lastAvailabilityUpdate: string | null;
  isStale: boolean;
  isDemo: boolean;
  categories: string[];
  prices: Record<string, { priceInr: number; unit: string; isVerified: boolean; effectiveAt: string }>;
  evChargers: {
    id: string;
    label: string;
    currentType: 'AC' | 'DC';
    maxPowerKw: number;
    pricePerKwh: number | null;
    operationalStatus: string;
    connectors: { connectorType: string; totalPorts: number; availablePorts: number }[];
  }[];
  distanceKm?: number;
  roadDistanceKm?: number;
  isFavorite?: boolean;
}
