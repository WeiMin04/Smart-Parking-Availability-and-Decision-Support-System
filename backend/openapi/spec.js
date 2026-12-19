// Source of truth for docs/api/openapi.yaml. Rebuild with `node scripts/build-openapi.js`;
// `--check` fails when the YAML or the implemented Express routes drift from this file.
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const nullable = (schema) => (schema.$ref ? { type: 'object', nullable: true, allOf: [schema] } : { ...schema, nullable: true });
const str = { type: 'string' };
const num = { type: 'number' };
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const arrayOf = (items) => ({ type: 'array', items });
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', required, properties });

const json = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const error = (description) => json(description, ref('Error'));
const body = (schema, required = true) => ({ required, content: { 'application/json': { schema } } });
const pathId = (name = 'id', description = 'Numeric identifier') => ({ name, in: 'path', required: true, schema: int, description });
const query = (name, schema, description) => ({ name, in: 'query', required: false, schema, description });
const auth = [{ bearerAuth: [] }];
const AUTH_ERRORS = { 401: error('Missing, invalid, expired or revoked session token') };
const ADMIN_ERRORS = { ...AUTH_ERRORS, 403: error('Signed in, but not an administrator') };
const NO_CONTENT = { 204: { description: 'Done; no response body' } };
const VERIFICATION_STATUSES = ['official_verified', 'operator_confirmed', 'manually_curated', 'user_reported', 'needs_review', 'expired'];

const schemas = {
  Error: obj({ message: str }),
  User: obj({
    id: int, name: str, email: str, role: { type: 'string', enum: ['driver', 'admin'] },
    usualMallId: nullable(int), usualMallName: nullable(str),
    preferredMaxCost: nullable(num), preferredMaxDistanceKm: nullable(num),
    preferLowCrowding: { type: 'integer', enum: [0, 1], description: 'MySQL boolean (0 or 1)' }
  }, ['id', 'name', 'email', 'role']),
  Session: obj({ token: { type: 'string', description: 'JWT (7 days). Carries the user\'s session version, so it stops working after a password change, a password reset or "sign out of all devices".' }, user: ref('User') }),
  Forecast: obj({
    score: nullable({ type: 'number', description: 'Forecast crowding-risk estimate 0–100, or null when there is not enough real data.' }),
    level: str, label: str, at: str, horizonHours: num, confidence: str, method: str, historicalScore: nullable(num)
  }, ['score', 'level', 'label', 'horizonHours', 'confidence', 'method']),
  Demand: {
    description: 'Parking Demand Index (PDI): a behaviour-derived crowding-risk estimate from app activity and trip plans. It is not occupancy, not a count of vacant bays and not a sensor reading. Google TrafficLayer shows road traffic only and does not feed PDI.',
    ...obj({
      score: nullable({ type: 'number', description: '0–100, or null when there is not enough real activity (sufficientData false).' }),
      level: str, label: str, sufficientData: bool,
      isOccupancy: { type: 'boolean', enum: [false], description: 'Always false: PDI is not an occupancy measurement.' },
      dataSource: { type: 'string', enum: ['real', 'synthetic', 'all'], description: '"real" unless DEMO_MODE is enabled.' },
      isDemo: bool, dataNote: str, method: str, confidence: str, confidenceMeaning: str, calculatedAt: str,
      counts: obj({ searches: int, views: int, navigationRequests: int, favourites: int }),
      uniqueUsers: int, events: int, interestScore: num,
      tripPressure: obj({ inbound: int, occupying: int, cancelled: int, proxy: num }),
      forecast: ref('Forecast'),
      decision: obj({ action: str, label: str, text: str, timingHint: nullable(str) }, ['action', 'label', 'text'])
    }, ['score', 'level', 'label', 'sufficientData', 'isOccupancy', 'dataSource', 'isDemo', 'method', 'confidence', 'forecast'])
  },
  VerificationStatus: {
    type: 'string',
    enum: VERIFICATION_STATUSES,
    description: 'Only official_verified (needs an http(s) source) and operator_confirmed (needs a reference) count as confirmed. needs_review and expired rates are never priced.'
  },
  RateStep: obj({ id: int, stepOrder: int, fromHour: int, toHour: nullable({ type: 'integer', description: 'null = open-ended last step' }), amount: num }),
  Rate: obj({
    id: int, parkingFacilityId: int, sourceId: int, sourceName: str, sourceType: str, sourceUrl: nullable(str),
    zone: str, graceMinutes: int, sourceReference: nullable(str), verificationStatus: ref('VerificationStatus'),
    confidenceStatus: { type: 'string', enum: ['verified', 'reported', 'unverified', 'expired'], description: 'Legacy label derived from verificationStatus.' },
    rateType: { type: 'string', enum: ['flat', 'hourly', 'progressive', 'daily_max', 'entry', 'overnight', 'other'] },
    dayType: { type: 'string', enum: ['weekday', 'weekend', 'public_holiday', 'all_days'] },
    vehicleType: nullable(str), startTime: nullable({ type: 'string', description: 'HH:MM' }), endTime: nullable({ type: 'string', description: 'HH:MM; may be earlier than startTime for windows that cross midnight' }),
    firstHourAmount: nullable(num), subsequentHourAmount: nullable(num), flatAmount: nullable(num), dailyMaxAmount: nullable(num),
    currency: str, rateDescriptionOriginal: nullable(str), validFrom: nullable(str), validUntil: nullable(str), lastVerifiedAt: nullable(str),
    notes: nullable(str), isActive: bool, steps: arrayOf(ref('RateStep')), summary: str, available: bool, freshnessLabel: str, requiresReview: bool
  }, ['id', 'parkingFacilityId', 'verificationStatus', 'confidenceStatus', 'rateType', 'dayType', 'currency', 'isActive', 'steps', 'summary', 'requiresReview']),
  RateDisplay: obj({
    available: bool, summary: str, freshnessLabel: str, sourceName: nullable(str), lastVerifiedAt: nullable(str),
    confidenceStatus: nullable(str), verificationStatus: { type: 'string', nullable: true, enum: [...VERIFICATION_STATUSES, null], description: 'Status of the primary rate; null when only a free-text rate exists' }, sourceReference: nullable(str),
    requiresReview: bool, rates: arrayOf(ref('Rate')), legacyRate: nullable({ type: 'string', description: 'Free-text rate shown when no structured rate exists' })
  }, ['available', 'summary', 'verificationStatus', 'requiresReview', 'rates']),
  PricingContext: obj({
    dayType: { type: 'string', enum: ['weekday', 'weekend', 'public_holiday'] },
    holidayCalendar: { type: 'string', enum: ['configured', 'not_configured'] },
    holidayNote: nullable({ type: 'string', description: 'Present when PUBLIC_HOLIDAY_DATES is not configured' })
  }),
  EstimatedCost: obj({
    available: bool,
    amount: nullable({ type: 'number', description: 'Estimated cost, or null when no rate can be priced' }),
    formatted: nullable({ type: 'string', description: 'For example "RM6.50"' }),
    currency: str, billableHours: int, durationMinutes: int,
    basis: { type: 'string', description: 'How the estimate was calculated (rate type and steps used). Present when available is true.' },
    capApplied: bool, verified: { type: 'boolean', description: 'True only for official_verified or operator_confirmed rates' },
    verificationStatus: ref('VerificationStatus'), disclaimer: str,
    reason: { type: 'string', description: 'Why no estimate is shown. Present when available is false.' },
    dayType: str, holidayNote: nullable(str)
  }, ['available', 'amount', 'formatted', 'dayType']),
  RateCoverage: obj({
    totalActiveCarParks: int, carParksWithStructuredRates: int, carParksWithoutStructuredRates: int, activeRateRecords: int,
    officialSourceVerified: int, operatorConfirmed: int, manuallyCurated: int, userReported: int, needsReview: int, expired: int, withoutSourceReference: int
  }),
  RateSource: obj({ id: int, name: str, sourceType: { type: 'string', enum: ['official_api', 'official_website', 'directory', 'manual', 'dataset'] }, baseUrl: nullable(str), notes: nullable(str), isActive: int }, ['id', 'name', 'sourceType']),
  RateInput: {
    type: 'object',
    description: 'Rejected with 400 when inconsistent: official_verified needs an http(s) source URL, operator_confirmed needs a reference, confirmed statuses need lastVerifiedAt, steps must start at hour 0 and be contiguous, and each rate type needs its amount fields.',
    required: ['parkingFacilityId', 'sourceId', 'rateType', 'dayType'],
    properties: {
      parkingFacilityId: int, sourceId: int, zone: str, graceMinutes: int, sourceReference: nullable(str), verificationStatus: ref('VerificationStatus'),
      rateType: str, dayType: str, vehicleType: nullable(str), startTime: nullable(str), endTime: nullable(str),
      firstHourAmount: nullable(num), subsequentHourAmount: nullable(num), flatAmount: nullable(num), dailyMaxAmount: nullable(num),
      currency: str, rateDescriptionOriginal: nullable(str), validFrom: nullable(str), validUntil: nullable(str), lastVerifiedAt: nullable(str), notes: nullable(str),
      steps: arrayOf(obj({ fromHour: int, toHour: nullable(int), amount: num }, ['fromHour', 'amount'])),
      force: { type: 'boolean', description: 'PATCH only: required to downgrade to a less-evidenced verification status' }
    }
  },
  SituationNote: obj({ id: int, mallId: int, kind: str, label: str, detail: nullable(str), createdAt: str }, ['id', 'kind', 'label', 'createdAt']),
  MallSummary: obj({
    id: int, name: str, address: str, city: str, opening_hours: nullable(str), latitude: nullable(str), longitude: nullable(str), status: str,
    parking_rate: nullable(str), parking_layout: nullable(str), demand: ref('Demand'), situationNotes: arrayOf(ref('SituationNote'))
  }, ['id', 'name', 'city', 'demand']),
  Alternative: obj({
    id: int, name: str, city: str, demand: ref('Demand'), distanceKm: nullable(num), structuredRate: ref('RateDisplay'),
    affordabilityScore: num, recommendationScore: num, reasons: arrayOf(str),
    scoreBreakdown: obj({ mode: str, inputs: { type: 'object' }, weights: { type: 'object' }, contributions: { type: 'object' }, total: num })
  }, ['id', 'name', 'demand', 'reasons']),
  MallDetail: obj({
    id: int, name: str, address: str, city: str, opening_hours: nullable(str), description: nullable(str), status: str,
    parking_rate: nullable(str), structuredRate: ref('RateDisplay'), parking: arrayOf({ type: 'object' }), demand: ref('Demand'),
    forecasts: { type: 'object', description: 'Keyed by horizon in hours (0, 1, 2)', additionalProperties: ref('Forecast') },
    visitingTime: obj({ available: bool, label: str, explanation: str, confidence: str }, ['available', 'label']),
    todayEvent: nullable(str), recommendation: str, recommendationsByHorizon: { type: 'object', additionalProperties: str },
    alternatives: arrayOf(ref('Alternative')), situationNotes: arrayOf(ref('SituationNote')), personalised: bool, isFavourite: bool, highRiskFavourite: bool, activeTrip: nullable(ref('Trip'))
  }, ['id', 'name', 'structuredRate', 'demand', 'forecasts', 'alternatives', 'isFavourite']),
  CompareItem: obj({
    id: int, name: str, address: str, city: str, demand: ref('Demand'), crowdingLabel: str, crowdingScore: nullable(num),
    structuredRate: ref('RateDisplay'), estimatedCost: ref('EstimatedCost'), parking_rate: nullable(str),
    distanceKm: nullable({ type: 'number', description: 'Straight-line distance when an origin is given' }),
    distanceKind: nullable({ type: 'string', enum: ['straight_line'] }), route: nullable({ type: 'object', description: 'Google route metrics when an origin is given and Maps is configured' }),
    visitingTime: { type: 'object' }, dataNote: str
  }, ['id', 'name', 'demand', 'crowdingLabel', 'crowdingScore', 'structuredRate', 'estimatedCost', 'distanceKm']),
  Popularity: obj({
    windowDays: int, dataSource: { type: 'string', enum: ['real', 'synthetic', 'all'] }, score: num,
    distinctUsers: { type: 'integer', description: 'Distinct signed-in users behind the ranking. At least two are required for a car park to appear.' },
    distinctViewers: int, distinctSearchers: int, distinctNavigators: int, distinctTrips: int, distinctFavourites: int
  }),
  PopularItem: obj({ id: int, name: str, city: str, demand: ref('Demand'), structuredRate: ref('RateDisplay'), popularity: ref('Popularity') }, ['id', 'name', 'demand', 'popularity']),
  Trip: obj({
    id: int, userId: int, mallId: int, status: { type: 'string', enum: ['PLANNING', 'NAVIGATING', 'ARRIVED', 'CANCELLED'] },
    plannedAt: str, navigationAt: nullable(str), arrivedAt: nullable(str), cancelledAt: nullable(str), mallName: str, city: str, address: str,
    demand: { ...ref('Demand') }
  }, ['id', 'mallId', 'status', 'mallName']),
  Notification: obj({ id: int, mallId: int, message: str, isRead: { type: 'integer', enum: [0, 1] }, createdAt: str }),
  Event: obj({ id: int, mallId: int, title: str, description: nullable(str), eventDate: str, createdAt: str, mallName: str }, ['id', 'mallId', 'title', 'eventDate']),
  AdminMall: obj({ id: int, name: str, address: str, city: str, openingHours: nullable(str), description: nullable(str), latitude: nullable(num), longitude: nullable(num), status: str, createdAt: str, parkingCount: int }, ['id', 'name', 'city', 'status']),
  AdminParking: obj({ id: int, mallId: int, name: str, totalBays: nullable(int), rateDescription: nullable(str), operatingHours: nullable(str), layoutDescription: nullable(str), status: str, mallName: str }, ['id', 'mallId', 'name', 'status'])
};

const mallInput = obj({ name: str, address: str, city: str, openingHours: nullable(str), description: nullable(str), latitude: nullable(num), longitude: nullable(num), status: { type: 'string', enum: ['active', 'inactive'] } }, ['name', 'address', 'city']);
const parkingInput = obj({ mallId: int, name: str, totalBays: nullable(int), rateDescription: nullable(str), operatingHours: nullable(str), layoutDescription: nullable(str), status: { type: 'string', enum: ['active', 'inactive'] } }, ['mallId', 'name']);
const eventInput = obj({ sourceUrl: str, mallId: int, title: str, eventDate: { type: 'string', description: 'YYYY-MM-DD' } }, ['mallId', 'title', 'eventDate']);
const rateWrite = obj({ id: int, rate: ref('Rate'), rates: arrayOf(ref('Rate')) }, ['rate']);

const paths = {
  '/health': { get: { tags: ['System'], summary: 'Health check', responses: { 200: json('Service is up', obj({ status: { type: 'string', enum: ['ok'] } })) } } },

  '/auth/register': { post: { tags: ['Auth'], summary: 'Create a driver account', requestBody: body(obj({ name: str, email: str, password: { type: 'string', minLength: 8 } })), responses: { 201: json('Account created and signed in', ref('Session')), 400: error('Invalid input'), 409: error('Email already registered'), 429: error('Too many attempts') } } },
  '/auth/login': { post: { tags: ['Auth'], summary: 'Sign in', requestBody: body(obj({ email: str, password: str })), responses: { 200: json('Signed in', ref('Session')), 400: error('Missing fields'), 401: error('Wrong email or password'), 429: error('Too many attempts (20 per 15 minutes)') } } },
  '/auth/forgot-password': {
    post: {
      tags: ['Auth'], summary: 'Request a password reset email',
      description: 'The response is identical whether or not the email belongs to an account. When SMTP is configured a single-use link (APP_BASE_URL/#reset=<token>) is emailed; only a hash of the token is stored and it is never logged. When SMTP is not configured no token is created and deliveryConfigured is false.',
      requestBody: body(obj({ email: str })),
      responses: { 200: json('Request accepted', obj({ message: str, deliveryConfigured: bool })), 400: error('Missing email'), 429: error('Too many requests (10 per 15 minutes)') }
    }
  },
  '/auth/reset-password': { post: { tags: ['Auth'], summary: 'Set a new password with an emailed reset token', description: 'Single use. Also signs out every existing session.', requestBody: body(obj({ token: str, newPassword: { type: 'string', minLength: 8 } })), responses: { 200: json('Password changed', obj({ message: str })), 400: error('Invalid or expired token, or weak password'), 429: error('Too many requests') } } },
  '/auth/me': { get: { tags: ['Auth'], summary: 'Current user', security: auth, responses: { 200: json('Signed-in user', obj({ user: ref('User') })), ...AUTH_ERRORS } } },
  '/auth/profile': { patch: { tags: ['Auth'], summary: 'Update name, usual car park and ranking preferences', security: auth, requestBody: body(obj({ name: str, usualMallId: nullable(int), preferredMaxCost: nullable(num), preferredMaxDistanceKm: nullable(num), preferLowCrowding: bool }, [])), responses: { 200: json('Updated; includes a refreshed token', ref('Session')), 400: error('Invalid input'), ...AUTH_ERRORS } } },
  '/auth/password': { patch: { tags: ['Auth'], summary: 'Change password', description: 'Signs out all other sessions and returns a new token for this one.', security: auth, requestBody: body(obj({ currentPassword: str, newPassword: { type: 'string', minLength: 8 } })), responses: { 200: json('Changed', obj({ message: str, token: str, user: ref('User') })), 400: error('Wrong current password or weak new password'), ...AUTH_ERRORS } } },
  '/auth/logout-all': { post: { tags: ['Auth'], summary: 'Sign out of all devices', description: 'Increments the session version, so every existing token, including the caller\'s, is rejected.', security: auth, responses: { 200: json('Signed out everywhere', obj({ message: str })), ...AUTH_ERRORS } } },

  '/malls': { get: { tags: ['Malls'], summary: 'List active car parks with crowding risk', parameters: [query('q', str, 'Filter by name or city')], responses: { 200: json('Car parks', arrayOf(ref('MallSummary'))) } } },
  '/malls/search': { post: { tags: ['Malls'], summary: 'Search car parks (logged as search activity)', requestBody: body(obj({ query: str })), responses: { 200: json('Matching car parks with nearby lots', arrayOf(ref('MallSummary'))), 400: error('Empty query'), 429: error('Too many searches') } } },
  '/malls/for-you': { get: { tags: ['Malls'], summary: 'Personal recommendations', security: auth, parameters: [query('arrivalAt', str, 'ISO timestamp with explicit timezone'), query('travelMinutes', int, 'Travel time when arrivalAt is absent'), query('zone', str, 'Default standard'), query('durationMinutes', int, '1–1440, default 120'), query('destinationLat', num, 'Destination latitude'), query('destinationLng', num, 'Destination longitude')], responses: { 200: json('Ranked recommendations', obj({ personalised: bool, method: str, usualMallId: nullable(int), activeTrip: nullable({ type: 'object' }), recommendations: arrayOf(ref('MallSummary')), recommendationTotal: int, hasMore: bool, previewLimit: int })), ...AUTH_ERRORS } } },
  '/malls/popular': { get: { tags: ['Malls'], summary: 'Popular Parking (30 days)', description: 'Counts each signed-in user once per car park and signal. Real data only unless DEMO_MODE is enabled; a car park needs at least two distinct users to appear.', parameters: [query('limit', int, '1–30, default 12'), query('source', { type: 'string', enum: ['real', 'synthetic', 'all'] }, 'Ignored (forced to real) unless DEMO_MODE is enabled')], responses: { 200: json('Popular car parks', obj({ windowDays: int, dataSource: str, isDemo: bool, label: str, items: arrayOf(ref('PopularItem')), previewLimit: int })) } } },
  '/malls/compare': {
    get: {
      tags: ['Malls'], summary: 'Compare 2–3 car parks',
      parameters: [query('arrivalAt', str, 'ISO timestamp with explicit timezone'), query('travelMinutes', int, 'Travel time when arrivalAt is absent'), query('zone', str, 'Default standard'), query('mallIds', str, 'Comma-separated ids (alias: ids)'), query('durationMinutes', int, '1–1440, default 120'), query('originLat', num, 'Optional origin for distance and route'), query('originLng', num, 'Optional origin for distance and route')],
      responses: { 200: json('Comparison', obj({ maxItems: int, durationMinutes: int, pricingContext: ref('PricingContext'), items: arrayOf(ref('CompareItem')) })), 400: error('Fewer than 2 or more than 3 ids'), 404: error('Not enough matching car parks') }
    }
  },
  '/malls/{id}': { get: { tags: ['Malls'], summary: 'Car-park detail', parameters: [pathId()], responses: { 200: json('Detail', ref('MallDetail')), 404: error('Not found or inactive') } } },
  '/malls/{id}/reports': { post: { tags: ['Malls'], summary: 'Leave a short-lived situation note', description: 'Community note shown for about 45 minutes. It does not change crowding risk.', security: auth, parameters: [pathId()], requestBody: body(obj({ kind: { type: 'string', enum: ['traffic', 'entrance_queue', 'closed_area', 'other'] }, detail: str }, ['kind'])), responses: { 201: json('Saved', obj({ report: ref('SituationNote'), message: str })), 400: error('Invalid kind or missing detail'), 404: error('Car park not found'), 429: error('Cooldown for this car park'), ...AUTH_ERRORS } } },
  '/malls/{id}/interactions': { post: { tags: ['Malls'], summary: 'Record an interaction (feeds PDI)', parameters: [pathId()], requestBody: body(obj({ type: { type: 'string', enum: ['search', 'view', 'navigation', 'favourite'] } })), responses: { 201: json('Recorded', obj({ demand: ref('Demand'), notification: nullable({ type: 'object' }) })), 400: error('Unsupported type'), 429: error('Too many interactions') } } },
  '/malls/{id}/recommendation': { get: { tags: ['Malls'], summary: 'Go/wait recommendation with alternatives', security: auth, parameters: [pathId()], responses: { 200: json('Recommendation', obj({ mallId: int, demandNow: ref('Demand'), demandForecast: ref('Forecast'), demand: ref('Demand'), message: str, text: str, alternatives: arrayOf(ref('Alternative')) })), ...AUTH_ERRORS } } },

  '/parking-rates': {
    get: { tags: ['Parking rates'], summary: 'Structured rates for one car park', parameters: [query('mallId', int, 'Mall id'), query('facilityId', int, 'Parking facility id (alias: parkingFacilityId)')], responses: { 200: json('Rates with verification status', ref('RateDisplay')), 400: error('mallId or facilityId required'), 404: error('Not found') } },
    post: { tags: ['Parking rates (admin)'], summary: 'Create a rate', security: auth, requestBody: body(ref('RateInput')), responses: { 201: json('Created', rateWrite), 400: error('Validation failed, or unknown facility or source'), ...ADMIN_ERRORS } }
  },
  '/parking-rates/compare': { get: { tags: ['Parking rates'], summary: 'Structured rates for several car parks', parameters: [query('arrivalAt', str, 'ISO timestamp with explicit timezone'), query('travelMinutes', int, 'Travel time when arrivalAt is absent'), query('zone', str, 'Default standard'), query('mallIds', str, 'Comma-separated mall ids (alias: ids)')], responses: { 200: json('Rates by mall', obj({ mallIds: arrayOf(int), ratesByMall: { type: 'object', additionalProperties: ref('RateDisplay') } })), 400: error('No ids') } } },
  '/parking-rates/admin': { get: { tags: ['Parking rates (admin)'], summary: 'All rates with coverage', security: auth, responses: { 200: json('Rates and coverage', obj({ rates: arrayOf({ allOf: [ref('Rate'), obj({ facilityName: str, mallId: int, mallName: str })] }), coverage: ref('RateCoverage') })), ...ADMIN_ERRORS } } },
  '/parking-rates/coverage': { get: { tags: ['Parking rates (admin)'], summary: 'Rate coverage summary', security: auth, responses: { 200: json('Coverage', ref('RateCoverage')), ...ADMIN_ERRORS } } },
  '/parking-rates/sources': {
    get: { tags: ['Parking rates (admin)'], summary: 'Rate sources', security: auth, responses: { 200: json('Sources', arrayOf(ref('RateSource'))), ...ADMIN_ERRORS } },
    post: { tags: ['Parking rates (admin)'], summary: 'Add a rate source', description: 'official_api and official_website sources need an http(s) baseUrl.', security: auth, requestBody: body(obj({ name: { type: 'string', minLength: 3, maxLength: 120 }, sourceType: { type: 'string', enum: ['official_api', 'official_website', 'directory', 'manual', 'dataset'] }, baseUrl: nullable(str), notes: nullable(str) }, ['name', 'sourceType'])), responses: { 201: json('Created', ref('RateSource')), 400: error('Invalid input'), 409: error('Duplicate name'), ...ADMIN_ERRORS } }
  },
  '/parking-rates/{id}': { patch: { tags: ['Parking rates (admin)'], summary: 'Update a rate', description: 'Fields not sent keep their stored values. Downgrading to a less-evidenced verification status needs force=true.', security: auth, parameters: [pathId()], requestBody: body({ ...ref('RateInput') }), responses: { 200: json('Updated', rateWrite), 400: error('Validation failed'), 404: error('Rate not found'), 409: error('Downgrade without force=true'), ...ADMIN_ERRORS } } },
  '/parking-rates/{id}/deactivate': { post: { tags: ['Parking rates (admin)'], summary: 'Deactivate a rate (kept for audit)', security: auth, parameters: [pathId()], responses: { 200: json('Deactivated', obj({ id: int, isActive: { type: 'boolean', enum: [false] } })), 404: error('Rate not found'), ...ADMIN_ERRORS } } },

  '/trips': {
    get: { tags: ['Trips'], summary: 'Trip history', security: auth, parameters: [query('status', { type: 'string', enum: ['PLANNING', 'NAVIGATING', 'ARRIVED', 'CANCELLED'] }, 'Filter'), query('limit', int, 'Maximum rows')], responses: { 200: json('Trips', obj({ trips: arrayOf(ref('Trip')) })), 400: error('Invalid status'), ...AUTH_ERRORS } },
    post: { tags: ['Trips'], summary: 'Plan a trip', description: 'Returns 200 with the existing trip if it is already planned to this car park; 409 if another trip is active and replace is not true.', security: auth, requestBody: body(obj({ mallId: int, replace: bool }, ['mallId'])), responses: { 200: json('Existing trip to the same car park', obj({ trip: ref('Trip') })), 201: json('Planned', obj({ trip: ref('Trip') })), 400: error('Missing mallId'), 404: error('Mall not found'), 409: json('Another trip is active', obj({ code: { type: 'string', enum: ['ACTIVE_TRIP'] }, message: str, trip: ref('Trip') })), ...AUTH_ERRORS } }
  },
  '/trips/active': { get: { tags: ['Trips'], summary: 'Active trip, if any', security: auth, responses: { 200: json('Active trip or null', obj({ trip: nullable(ref('Trip')) })), ...AUTH_ERRORS } } },
  '/trips/{id}': { get: { tags: ['Trips'], summary: 'One trip', security: auth, parameters: [pathId()], responses: { 200: json('Trip', obj({ trip: ref('Trip') })), 404: error('Not found'), ...AUTH_ERRORS } } },
  '/trips/{id}/navigate': { post: { tags: ['Trips'], summary: 'Start navigation', security: auth, parameters: [pathId()], responses: { 200: json('Navigating', obj({ trip: ref('Trip'), demand: ref('Demand'), notification: nullable({ type: 'object' }) }, ['trip'])), 400: error('Invalid id or transition'), 404: error('Not found'), ...AUTH_ERRORS } } },
  '/trips/{id}/arrive': { post: { tags: ['Trips'], summary: 'Mark arrived', security: auth, parameters: [pathId()], responses: { 200: json('Arrived', obj({ trip: ref('Trip') })), 400: error('Invalid id or transition'), 404: error('Not found'), ...AUTH_ERRORS } } },
  '/trips/{id}/cancel': { post: { tags: ['Trips'], summary: 'Cancel', security: auth, parameters: [pathId()], responses: { 200: json('Cancelled', obj({ trip: ref('Trip') })), 400: error('Invalid id or transition'), 404: error('Not found'), ...AUTH_ERRORS } } },

  '/saved': { get: { tags: ['Saved'], summary: 'Saved car parks', security: auth, responses: { 200: json('Saved car parks', arrayOf(ref('MallSummary'))), ...AUTH_ERRORS } } },
  '/saved/{mallId}': {
    post: { tags: ['Saved'], summary: 'Save a car park', security: auth, parameters: [pathId('mallId', 'Mall id')], responses: { 201: json('Saved', obj({ saved: bool })), 404: error('Mall not found'), ...AUTH_ERRORS } },
    delete: { tags: ['Saved'], summary: 'Remove a saved car park', security: auth, parameters: [pathId('mallId', 'Mall id')], responses: { ...NO_CONTENT, ...AUTH_ERRORS } }
  },

  '/notifications': { get: { tags: ['Notifications'], summary: 'Notifications', security: auth, responses: { 200: json('Notifications', arrayOf(ref('Notification'))), ...AUTH_ERRORS } } },
  '/notifications/read-all': { patch: { tags: ['Notifications'], summary: 'Mark all read', security: auth, responses: { ...NO_CONTENT, ...AUTH_ERRORS } } },
  '/notifications/{id}/read': { patch: { tags: ['Notifications'], summary: 'Mark one read', security: auth, parameters: [pathId()], responses: { ...NO_CONTENT, ...AUTH_ERRORS } } },

  '/places/map-config': { get: { tags: ['Places'], summary: 'Browser Maps JavaScript API key', description: 'Returns the browser key; restrict it by HTTP referrer in Google Cloud.', responses: { 200: json('Key', obj({ apiKey: str })), 503: error('Google Maps not configured') } } },
  '/places/route': { post: { tags: ['Places'], summary: 'Driving route metrics (Google Routes)', requestBody: body(obj({ originLat: num, originLng: num, destinationLat: num, destinationLng: num })), responses: { 200: json('Route', { type: 'object' }), 400: error('Coordinates missing'), 429: error('Too many requests (30 per minute)') } } },
  '/places/nearby': { post: { tags: ['Places'], summary: 'Resolve a place and find nearby car parks', requestBody: body(obj({ query: str, placeId: str, name: str, address: str, latitude: num, longitude: num }, [])), responses: { 200: json('Place and nearby car parks', obj({ place: { type: 'object' } }, ['place'])), 400: error('No place given'), 404: error('Place not found'), 429: error('Too many requests') } } },

  '/admin/summary': { get: { tags: ['Admin'], summary: 'Dashboard KPIs', security: auth, parameters: [query('source', { type: 'string', enum: ['real', 'synthetic', 'all'] }, 'Data-source filter')], responses: { 200: json('Summary', obj({ window: str, dataSourceFilter: str, dataSourceBreakdown: obj({ realTotal: int, syntheticTotal: int, real1h: int, synthetic1h: int }), disclaimer: str, kpis: { type: 'object' }, interactionMixToday: { type: 'object' }, funnel: { type: 'object' }, demandRanking: arrayOf({ type: 'object' }), todayEvents: arrayOf(ref('Event')) })), ...ADMIN_ERRORS } } },
  '/admin/analytics': { get: { tags: ['Admin'], summary: 'Demand analytics for all car parks', security: auth, responses: { 200: json('Analytics', obj({ window: str, forecastHorizon: str, disclaimer: str, malls: arrayOf({ type: 'object' }), pdiTrend24h: arrayOf({ type: 'object' }), pdiTrend7d: arrayOf({ type: 'object' }), topDemand: arrayOf({ type: 'object' }) })), ...ADMIN_ERRORS } } },
  '/admin/analytics/{id}': { get: { tags: ['Admin'], summary: 'Demand analytics for one car park', security: auth, parameters: [pathId()], responses: { 200: json('Analytics', obj({ mall: { type: 'object' }, parking: arrayOf({ type: 'object' }), demand: ref('Demand'), forecast: ref('Forecast'), recentActivity: arrayOf({ type: 'object' }), tripActivity: { type: 'object' } }, ['mall', 'demand', 'forecast'])), 404: error('Mall not found'), ...ADMIN_ERRORS } } },
  '/admin/reports': { get: { tags: ['Admin'], summary: 'Review the latest 100 situation reports', security: auth,
    responses: { 200: json('Reports', obj({ reports: arrayOf(obj({ id: int, mallName: str, kind: str, detail: nullable(str), createdAt: str, status: str })) })), ...ADMIN_ERRORS } } },
  '/admin/reports/{id}': { patch: { tags: ['Admin'], summary: 'Hide or restore an unexpired report', security: auth, parameters: [pathId()],
    requestBody: body(obj({ hidden: bool })), responses: { ...NO_CONTENT, 400: error('Invalid input'), 404: error('Missing or expired'), ...ADMIN_ERRORS } } },
  '/admin/interactions': { get: { tags: ['Admin'], summary: 'Interaction trends', security: auth, parameters: [query('days', int, 'Window in days'), query('mallId', int, 'Filter by mall')], responses: { 200: json('Interactions', obj({ days: int, byType: { type: 'object' }, trend: arrayOf({ type: 'object' }), topMalls: { type: 'object' } })), ...ADMIN_ERRORS } } },
  '/admin/trips': { get: { tags: ['Admin'], summary: 'Trip funnel', security: auth, responses: { 200: json('Trips', obj({ today: { type: 'object' }, allTime: { type: 'object' }, active: int, rates: { type: 'object' }, byMall: arrayOf({ type: 'object' }) })), ...ADMIN_ERRORS } } },
  '/admin/users': { get: { tags: ['Admin'], summary: 'Accounts', security: auth, parameters: [query('q', str, 'Search name or email')], responses: { 200: json('Users', obj({ users: arrayOf(obj({ id: int, name: str, email: str, role: str, createdAt: str, interactions: int, trips: int, lastActivity: nullable(str) }, ['id', 'name', 'email', 'role'])) })), ...ADMIN_ERRORS } } },
  '/admin/users/{id}': { patch: { tags: ['Admin'], summary: 'Change role (takes effect on the user\'s next request)', security: auth, parameters: [pathId()], requestBody: body(obj({ role: { type: 'string', enum: ['driver', 'admin'] } })), responses: { 200: json('Updated', obj({ user: { type: 'object' } })), 400: error('Invalid role, last admin or own role'), 404: error('Account not found'), ...ADMIN_ERRORS } } },
  '/admin/malls': {
    get: { tags: ['Admin'], summary: 'Malls', security: auth, responses: { 200: json('Malls', obj({ malls: arrayOf(ref('AdminMall')) })), ...ADMIN_ERRORS } },
    post: { tags: ['Admin'], summary: 'Create a mall', security: auth, requestBody: body(mallInput), responses: { 201: json('Created', obj({ mall: ref('AdminMall') })), 400: error('Invalid input'), ...ADMIN_ERRORS } }
  },
  '/admin/malls/{id}': { patch: { tags: ['Admin'], summary: 'Update a mall', security: auth, parameters: [pathId()], requestBody: body({ ...mallInput, required: [] }), responses: { 200: json('Updated', obj({ mall: ref('AdminMall') })), 400: error('Invalid input'), 404: error('Not found'), ...ADMIN_ERRORS } } },
  '/admin/parking': {
    get: { tags: ['Admin'], summary: 'Parking facilities', security: auth, parameters: [query('mallId', int, 'Filter by mall')], responses: { 200: json('Facilities', obj({ parking: arrayOf(ref('AdminParking')) })), ...ADMIN_ERRORS } },
    post: { tags: ['Admin'], summary: 'Create a parking facility', security: auth, requestBody: body(parkingInput), responses: { 201: json('Created', obj({ parking: ref('AdminParking') })), 400: error('Invalid input'), 404: error('Mall not found'), ...ADMIN_ERRORS } }
  },
  '/admin/parking/{id}': { patch: { tags: ['Admin'], summary: 'Update a parking facility', security: auth, parameters: [pathId()], requestBody: body({ ...parkingInput, required: [] }), responses: { 200: json('Updated', obj({ parking: ref('AdminParking') })), 400: error('Invalid input'), 404: error('Not found'), ...ADMIN_ERRORS } } },
  '/admin/events': {
    get: { tags: ['Admin'], summary: 'Mall events', security: auth, parameters: [query('mallId', int, 'Filter by mall'), query('upcoming', bool, 'Only today and later')], responses: { 200: json('Events', obj({ events: arrayOf(ref('Event')) })), ...ADMIN_ERRORS } },
    post: { tags: ['Admin'], summary: 'Create an event', security: auth, requestBody: body(eventInput), responses: { 201: json('Created', obj({ event: ref('Event') })), 400: error('Invalid input'), 404: error('Mall not found'), 409: error('Duplicate event for that mall and date'), ...ADMIN_ERRORS } }
  },
  '/admin/events/{id}': {
    patch: { tags: ['Admin'], summary: 'Update an event', security: auth, parameters: [pathId()], requestBody: body({ ...eventInput, required: [] }), responses: { 200: json('Updated', obj({ event: ref('Event') })), 400: error('Invalid input'), 404: error('Not found'), 409: error('Duplicate'), ...ADMIN_ERRORS } },
    delete: { tags: ['Admin'], summary: 'Delete an event', security: auth, parameters: [pathId()], responses: { ...NO_CONTENT, 404: error('Not found'), ...ADMIN_ERRORS } }
  }
};

for (const [route, item] of Object.entries(paths)) {
  for (const [method, operation] of Object.entries(item)) {
    const words = route.split('/').filter(Boolean).map((part) => part.replace(/[{}]/g, '').replace(/-(\w)/g, (_, c) => c.toUpperCase()));
    operation.operationId = [method, ...words].map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join('');
    if (!operation.security) operation.security = [];
  }
}

export const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Parkwise Smart Parking Decision-Support API',
    version: '2.0.0',
    description: [
      'REST API for Parkwise.',
      'PDI (Parking Demand Index) is a behaviour-derived crowding-risk estimate (0–100) from app activity and trip plans. It is not occupancy, not a count of vacant bays and not a sensor reading. Production responses use real activity only; synthetic data appears only when DEMO_MODE is enabled and is labelled (dataSource, isDemo).',
      'Parking rates carry a verification status. Seeded rates are manually curated, not officially verified, and tariffs flagged needs_review are never priced.',
      'Generated from backend/openapi/spec.js; `node scripts/build-openapi.js --check` verifies that every implemented route is documented.'
    ].join('\n\n')
  },
  servers: [{ url: 'http://localhost:4000/api', description: 'Local development server' }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }, schemas },
  paths
};
