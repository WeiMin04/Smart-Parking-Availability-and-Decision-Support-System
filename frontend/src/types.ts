export type DemandLevel = 'low' | 'moderate' | 'high' | 'very_high' | string;
export type ConfidenceLevel = 'low' | 'medium' | 'high' | string;
export type AuthMode = 'login' | 'register' | 'reset';
export type AppView = 'home' | 'saved' | 'trips' | 'notifications' | 'profile' | 'analytics' | 'dashboard';
export type TripStatus = 'PLANNING' | 'NAVIGATING' | 'ARRIVED' | 'CANCELLED' | string;
export type ActiveStatus = 'active' | 'inactive' | string;
export type UserRole = 'driver' | 'admin' | string;
export type IconName = 'search' | 'pin' | 'car' | 'arrow' | 'clock' | 'spark' | 'bookmark' | 'close' | 'user' | 'bell' | 'check' | 'help' | 'compare';

export interface User {
  id: number;
  name: string;
  email?: string;
  role?: UserRole;
  usualMallId?: number | null;
  usualMallName?: string | null;
  preferredMaxCost?: number | null;
  preferredMaxDistanceKm?: number | null;
  preferLowCrowding?: boolean | number | null;
}

export interface StructuredRate {
  available: boolean;
  summary: string;
  freshnessLabel?: string | null;
  sourceName?: string | null;
  lastVerifiedAt?: string | null;
  confidenceStatus?: string | null;
  verificationStatus?: RateVerificationStatus | null;
  sourceReference?: string | null;
  requiresReview?: boolean;
  legacyRate?: string | null;
}

export type RateVerificationStatus =
  | 'official_verified'
  | 'operator_confirmed'
  | 'manually_curated'
  | 'user_reported'
  | 'needs_review'
  | 'expired';

export interface VisitingTime {
  available: boolean;
  label: string;
  explanation: string;
  confidence?: string;
  windowStartHour?: number | null;
  windowEndHour?: number | null;
}

export interface RouteMetrics {
  available: boolean;
  straightLineKm?: number | null;
  routeDistanceKm?: number | null;
  durationMinutes?: number | null;
  durationInTrafficMinutes?: number | null;
  distanceLabel?: string;
  etaLabel?: string | null;
  method?: string;
  message?: string;
}

export interface EstimatedCost {
  available: boolean;
  amount: number | null;
  formatted: string | null;
  currency?: string;
  billableHours?: number;
  durationMinutes?: number;
  basis?: string;
  capApplied?: boolean;
  verified?: boolean;
  verificationStatus?: RateVerificationStatus | null;
  disclaimer?: string;
  reason?: string;
  dayType?: string;
  holidayNote?: string | null;
}

export interface CompareItem {
  id: number;
  name: string;
  address: string;
  city: string;
  opening_hours?: string | null;
  crowdingLabel?: string | null;
  crowdingScore?: number | null;
  structuredRate?: StructuredRate | null;
  estimatedCost?: EstimatedCost | null;
  parking_rate?: string | null;
  distanceKm?: number | null;
  route?: RouteMetrics | null;
  visitingTime?: VisitingTime | null;
}

export interface Session {
  token: string | null;
  user: User | null;
}

export interface DemandForecast {
  /** null when there is insufficient activity data for an estimate. */
  score: number | null;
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
  /** null with level 'insufficient_data' when no recorded activity or trip signal exists. */
  score: number | null;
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
  sufficientData?: boolean;
  confidenceMeaning?: 'data_sufficiency' | string;
  dataSource?: 'real' | 'real+synthetic' | string;
  isDemo?: boolean;
  dataNote?: string;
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
  structuredRate?: StructuredRate | null;
  visitingTime?: VisitingTime | null;
  todayEventDetail?: { title: string; description?: string | null } | null;
  personalised?: boolean;
  decisionScore?: number;
  reasons?: string[];
  alternatives?: Mall[];
  situationNotes?: SituationNote[];
  isUsual?: boolean;
  isFavourite?: boolean;
  highRiskFavourite?: boolean;
  popularity?: {
    windowDays?: number;
    distinctViewers?: number;
    distinctSearchers?: number;
    distinctNavigators?: number;
    distinctTrips?: number;
    distinctFavourites?: number;
  };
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
