export type DemandLevel = 'low' | 'moderate' | 'high' | 'very_high' | string;
export type ConfidenceLevel = 'low' | 'medium' | 'high' | string;
export type AuthMode = 'login' | 'register' | 'reset';
export type AppView = 'home' | 'saved' | 'trips' | 'notifications' | 'profile' | 'analytics' | 'dashboard';
export type TripStatus = 'PLANNING' | 'NAVIGATING' | 'ARRIVED' | 'CANCELLED' | string;
export type ActiveStatus = 'active' | 'inactive' | string;
export type UserRole = 'driver' | 'admin' | string;
export type IconName = 'search' | 'pin' | 'car' | 'arrow' | 'clock' | 'spark' | 'bookmark' | 'close' | 'user' | 'bell' | 'check';

export interface User {
  id: number;
  name: string;
  email?: string;
  role?: UserRole;
  usualMallId?: number | null;
  usualMallName?: string | null;
}

export interface Session {
  token: string | null;
  user: User | null;
}

export interface DemandForecast {
  score: number;
  level: DemandLevel;
  label: string;
  horizonHours?: number;
  confidence?: ConfidenceLevel;
  method?: string;
}

export interface DemandCounts {
  searches?: number;
  views?: number;
  navigationRequests?: number;
  favourites?: number;
}

export interface LeaveHomeDecision {
  action: 'go_now' | 'wait' | 'try_another' | string;
  label: string;
  text: string;
  timingHint?: string | null;
}

export interface TripPressure {
  inbound?: number;
  occupying?: number;
  cancelled?: number;
  proxy?: number;
}

export interface Demand {
  score: number;
  level: DemandLevel;
  label: string;
  forecast?: DemandForecast;
  forecasts?: Record<number, DemandForecast>;
  counts?: DemandCounts;
  calculatedAt?: string;
  confidence?: ConfidenceLevel;
  confidenceHint?: string;
  window?: string;
  method?: string;
  interestScore?: number;
  tripPressure?: TripPressure;
  decision?: LeaveHomeDecision;
  isOccupancy?: boolean;
}

export interface ParkingLot {
  id: number;
  name: string;
  total_bays?: number;
  rate_description?: string;
  operating_hours?: string;
  layout_description?: string;
}

export interface Mall {
  id: number;
  name: string;
  city: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
  distanceKm?: number | null;
  nearbyPlace?: boolean;
  opening_hours?: string;
  description?: string;
  todayEvent?: string | null;
  demand: Demand;
  recommendation?: string;
  recommendationsByHorizon?: Record<number, string>;
  forecasts?: Record<number, DemandForecast>;
  parking?: ParkingLot[];
  parking_rate?: string | null;
  parking_layout?: string | null;
  personalised?: boolean;
  decisionScore?: number;
  reasons?: string[];
  alternatives?: Mall[];
  situationNotes?: SituationNote[];
  isUsual?: boolean;
}

export interface SituationNote {
  id: number;
  mallId?: number;
  kind: string;
  label: string;
  detail?: string | null;
  createdAt?: string;
  minutesAgo?: number;
}

export interface NotificationItem {
  id: number;
  message: string;
  createdAt?: string;
  mallId?: number | null;
  isRead?: boolean | number | string;
}

export interface Trip {
  id: number;
  mallId: number;
  mallName: string;
  city?: string;
  address?: string;
  status: TripStatus;
  plannedAt?: string | null;
  navigationAt?: string | null;
  arrivedAt?: string | null;
  cancelledAt?: string | null;
  demand?: Demand;
}

export interface ForYouPayload {
  personalised: boolean;
  recommendations: Mall[];
}

export interface MapPlace {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface NearbyParkingPlace extends MapPlace {
  id: string;
  distanceKm: number | null;
  rate: string | null;
  matchedMall?: string | null;
  isPrimary?: boolean;
}

export type JsonMap = Record<string, unknown>;
