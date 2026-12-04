import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './admin';
import { SESSION_EXPIRED_EVENT, apiFetch, errorMessage, readJson, takeResetTokenFromUrl } from './api';
import { CompareModal, CompareTray, EstimatedCrowdingBlock, ModalFrame, NearbyPlacePopup, PreferencesModal, RateProvenance, SeeMoreList, UserGuideModal, VisitingTimeBlock } from './driverExtras';
import { GoogleTrafficMap, type MapPlacePick } from './googleMap';
import { mapsDirectionsUrl, mapsNearbyParkingUrl, mapsPlaceUrl, openMaps } from './maps';
import type { AuthMode, AppView, CompareItem, DemandLevel, IconName, Mall, MapPlace, NearbyParkingPlace, NotificationItem, Session, SituationNote, Trip, User } from './types';
import './styles.css';

const SESSION_KEY = 'parkwise-session';
const captureScreen = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('parkwiseCapture');
const linkedResetToken = typeof window === 'undefined' ? '' : takeResetTokenFromUrl();

function loadSession(): Session {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) as Session : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
}

function saveSession(session: Session) {
  if (!session?.token) localStorage.removeItem(SESSION_KEY);
  else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'U';
}

const VIEW_LOADING_COPY: Partial<Record<AppView, string>> = {
  home: 'Finding a better time to park…',
  saved: 'Opening your saved malls…',
  trips: 'Opening your trip history…',
  notifications: 'Checking parking-risk alerts…',
  profile: 'Opening your settings…',
  analytics: 'Loading demand analytics…'
};

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function PageLoader({ destination }: { destination: AppView | null }) {
  return (
    <div className="page-loader" role="status" aria-live="polite" aria-busy="true">
      <div className="page-loader-orb" aria-hidden="true">
        <span className="page-loader-ring" />
        <span className="page-loader-mark">P</span>
      </div>
      <p className="page-loader-brand">Park<span>wise</span></p>
      <small>{(destination && VIEW_LOADING_COPY[destination]) || 'Loading the next page…'}</small>
      <div className="page-loader-bar" aria-hidden="true"><i /></div>
    </div>
  );
}

const FEATURED_MALL_NAMES = [
  'Sunway Pyramid Indoor Parking',
  'Sunway Pyramid Outdoor Parking',
  'Sunway Lagoon Parking',
  'Sunway Geo Avenue Parking',
  'Sunway Square Mall Parking',
  'Sunway Medical Centre Parking',
  'Suria KLCC Parking',
  'Pavilion Kuala Lumpur Parking',
  'Mid Valley Megamall Parking',
  '1 Utama Parking'
];
const EXPLORE_PREVIEW = 3;

const icon = (name: IconName, size = 20) => {
  const paths: Record<IconName, React.ReactNode> = {
    search: <><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></>,
    pin: <><path d="M12 21s7-5.2 7-12a7 7 0 1 0-14 0c0 6.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></>,
    car: <><path d="M5 16 6.5 9h11L19 16"/><path d="M3 16h18v3H3zM6 19v2m12-2v2"/><circle cx="7.5" cy="15" r="1"/><circle cx="16.5" cy="15" r="1"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    clock: <><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></>,
    spark: <path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/>,
    bookmark: <path d="M7 4h10v17l-5-3-5 3V4Z"/>,
    close: <><path d="m7 7 10 10M17 7 7 17"/></>,
    user: <><circle cx="12" cy="8" r="3.2"/><path d="M5 19c1.4-3.2 3.9-5 7-5s5.6 1.8 7 5"/></>,
    bell: <><path d="M6 16h12l-1.2-2.1V10a4.8 4.8 0 0 0-9.6 0v3.9L6 16Z"/><path d="M10 16a2 2 0 0 0 4 0"/></>,
    check: <><path d="M5 12.5 9.5 17 19 7"/></>,
    help: <><circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.4 2.4 0 1 1 3.5 2.1c-.8.5-1.3 1-1.3 2"/><circle cx="12" cy="16.5" r="0.8"/></>,
    compare: <><path d="M7 4h3v16H7zM14 8h3v12h-3z"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
};
const isUnread = (item: NotificationItem) => item.isRead !== true && item.isRead !== 1 && item.isRead !== '1';
const demandCopy: Record<string, string> = {
  low: 'Go now — crowding risk is low.',
  moderate: 'Go now, but allow a little extra time.',
  high: 'Wait or try another nearby car park — crowding risk is high.',
  very_high: 'Try another nearby car park — crowding risk is very high.',
  insufficient_data: 'No estimate yet — not enough recent Parkwise activity here. Actual occupancy data is unavailable.'
};
const hasScore = (score?: number | null): score is number => score != null && Number.isFinite(Number(score));
const scoreOutOf = (score?: number | null) => (hasScore(score) ? `${score}/100` : 'no estimate');
const demandClass = (level?: DemandLevel) => `demand-chip ${String(level || 'low').replace('_', '-')}`;
const parkingRate = (mall: Mall) => mall.parking_rate || mall.parking?.[0]?.rate_description || '';
/** Split catalog rate copy into short lines so drivers can scan weekday / weekend / source. */
function formatRateLines(rate: string) {
  const text = String(rate || '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  return text
    .replace(/\s*\|\s*/g, '. ')
    .replace(/\.\s+(?=(Weekdays?|Weekends?(?:\/PH)?|Premier|Regular|Registered|Premium|Hotel|Outdoor|Entrance|Mon–|Sat|Sun|Source|From|Confirm|No |Same |Nearby|NU |BRT |SunU))/gi, '.\n')
    .replace(/\s+(?=(Weekdays?|Weekends?(?:\/PH)?|Premier|Regular|Registered|Premium|Source):)/gi, '\n')
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean);
}
function RateBlock({ rate, className = '' }: { rate: string; className?: string }) {
  const lines = formatRateLines(rate);
  if (!lines.length) return null;
  return (
    <div className={`rate-block ${className}`.trim()}>
      <span className="rate-block-label">Rate</span>
      <ul className="rate-block-lines">
        {lines.map(line => <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}
const usualId = (user?: User | null) => Number(user?.usualMallId) || 0;
function minutesAgoLabel(note: SituationNote) {
  const minutes = Number(note.minutesAgo);
  if (Number.isFinite(minutes) && minutes <= 1) return 'just now';
  if (Number.isFinite(minutes)) return `${minutes} min ago`;
  return 'recently';
}
const confidenceLabel = (value?: string) => value === 'high' ? 'High confidence' : value === 'medium' ? 'Medium confidence' : 'Low confidence';
const confidenceHintText = (demand?: Mall['demand'] | null) => (
  demand?.confidenceHint
  || (demand?.confidence === 'high'
    ? 'Based on stronger recent activity'
    : demand?.confidence === 'medium'
      ? 'Based on a moderate amount of recent activity'
      : 'Based on few users today — treat this as a light estimate')
);
const mallTone = (mall: Mall) => `tone-${(Number(mall.id) % 4) + 1}`;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function resolveMatchedMall(place: NearbyParkingPlace, malls: Mall[]): Mall | null {
  if (!place.matchedMall) return null;
  const target = place.matchedMall.trim().toLowerCase();
  return malls.find((m) => m.name.trim().toLowerCase() === target)
    || malls.find((m) => m.name.toLowerCase().includes(target) || target.includes(m.name.toLowerCase()))
    || null;
}

function formatShortDate(iso?: string | null) {
  if (!iso) return 'Today';
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch {
    return 'Today';
  }
}

function formatAlertUpdate(item: NotificationItem, malls: Mall[]) {
  const relatedMall = item.mallId ? malls.find((m) => m.id === item.mallId)?.name || null : null;
  const raw = String(item.message || '').replace(/\s+/g, ' ').trim();
  let title = 'Parking Update';
  let summary = raw;

  if (/crowding risk has increased|moved to (high|very high)/i.test(raw)) {
    title = 'Crowding Risk Increase';
  } else if (/usually (high|very high)/i.test(raw)) {
    title = 'Expected Peak Window';
  } else if (/event/i.test(raw) || /today/i.test(raw)) {
    title = 'Event Parking Notice';
  }

  if (summary.length > 125) {
    summary = `${summary.slice(0, 122).trimEnd()}…`;
  }

  return {
    title,
    dateLabel: formatShortDate(item.createdAt),
    carPark: relatedMall,
    summary
  };
}

function DemandMeter({ score, level }: { score?: number | null; level?: DemandLevel }) {
  if (!hasScore(score)) {
    return <div className="demand-meter insufficient" title="No crowding-risk estimate: insufficient activity data" aria-hidden="true" />;
  }
  const safe = Math.max(0, Math.min(100, Number(score) || 0));
  return (
    <div className="demand-meter" title={`Crowding-risk score ${safe} of 100`} aria-hidden="true">
      <span className={`demand-meter-fill ${level?.replace('_', '-') || 'low'}`} style={{ width: `${safe}%` }} />
    </div>
  );
}

function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="hero-orbs"><i/><i/><i/></div>
      <div className="route route-one"/>
      <div className="route route-two"/>
      <div className="map-card">
        <span className="map-pin pin-one">{icon('pin', 18)}</span>
        <span className="map-pin pin-two">{icon('pin', 18)}</span>
        <div className="car-marker">{icon('car', 28)}</div>
        <div className="map-label"><b>Leave-home check</b><small>Crowding risk · last hour</small></div>
      </div>
    </div>
  );
}

function MallCard({ mall, saved, usual, compared, onToggleSaved, onOpen, onCompare }: {
  mall: Mall;
  saved: boolean;
  usual?: boolean;
  compared?: boolean;
  onToggleSaved: (id: number) => void;
  onOpen: (id: number) => void;
  onCompare?: (mall: Mall) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article className={`mall-card ${expanded ? 'expanded' : 'compact'}`} style={{ ['--stagger' as string]: `${(Number(mall.id) % 9) * 55}ms` } as React.CSSProperties}>
      <div className="card-top">
        <span className={demandClass(mall.demand.level)}><i/> {mall.demand.label}</span>
        <div className="card-top-actions">
          {onCompare && (
            <button
              type="button"
              className={`compare-toggle ${compared ? 'active' : ''}`}
              onClick={event => { event.stopPropagation(); onCompare(mall); }}
              aria-label={compared ? `Remove ${mall.name} from comparison` : `Add ${mall.name} to comparison`}
            >
              {icon('compare', 18)}
            </button>
          )}
          <button className={`save-button ${saved ? 'saved' : ''}`} onClick={event => { event.stopPropagation(); onToggleSaved(mall.id); }} aria-label={saved ? `Remove ${mall.name} from saved malls` : `Save ${mall.name}`}>{icon('bookmark', 19)}</button>
        </div>
      </div>
      <div className={`mall-visual ${mallTone(mall)}`}>
        <div className="building building-a"/>
        <div className="building building-b"/>
        <div className="parking-sign">P</div>
        <span>{mall.city}</span>
        {mall.todayEvent && <em className="event-flag">Event today</em>}
        {usual && <em className="usual-flag">Your usual</em>}
      </div>
      <div className="card-content">
        <h3>{mall.name}</h3>
        {mall.nearbyPlace && <em className="nearby-flag">Nearby this search{mall.distanceKm != null ? ` · ${mall.distanceKm} km` : ''}</em>}
        <p className="location">{icon('pin', 16)} {expanded ? mall.address : mall.city}</p>
        <EstimatedCrowdingBlock compact demand={mall.demand} />
        {expanded && (
          <div className="card-extra">
            {parkingRate(mall) && <RateBlock rate={parkingRate(mall)} className="card-rate" />}
            {mall.situationNotes?.[0] && (
              <p className="situation-note">{mall.situationNotes[0].label} · {minutesAgoLabel(mall.situationNotes[0])}. Community note, not crowding risk.</p>
            )}
            <p className="card-decision">{mall.demand.decision?.text || demandCopy[mall.demand.level] || demandCopy.low}</p>
            {mall.demand.forecast && mall.demand.forecast.level !== mall.demand.level && (
              <p className="forecast-hint">Usually {mall.demand.forecast.label.toLowerCase()} in about {mall.demand.forecast.horizonHours || 2} hours.</p>
            )}
            <button className="view-button" onClick={() => onOpen(mall.id)}>View Details {icon('arrow', 17)}</button>
            <button type="button" className="maps-link" onClick={() => openMaps(mapsDirectionsUrl(mall))}>Navigate in Google Maps {icon('arrow', 17)}</button>
          </div>
        )}
        <button
          type="button"
          className="card-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(open => !open)}
        >
          {expanded ? 'View less' : 'View more'}
        </button>
      </div>
    </article>
  );
}

function AuthDialog({ mode, onModeChange, onClose, onSuccess, initialResetToken = '' }: { mode: AuthMode; onModeChange: (mode: AuthMode) => void; onClose: () => void; onSuccess: (session: Session) => void; initialResetToken?: string }) {
  const isRegister = mode === 'register';
  const isReset = mode === 'reset';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState(mode === 'reset' ? initialResetToken : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const firstMode = useRef(true);
  useEffect(() => {
    if (firstMode.current) {
      firstMode.current = false;
      return;
    }
    setError('');
    setInfo('');
    setResetToken('');
    setPassword('');
    setConfirmPassword('');
  }, [mode]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setInfo('');
    if (isRegister && !name.trim()) return setError('Enter your name.');
    if (!isReset && !email.trim()) return setError('Enter your email.');
    if (isReset && !resetToken.trim() && !email.trim()) return setError('Enter your email to request a reset, or paste your reset token.');
    if (!isReset && password.length < 8) return setError('Use a password with at least 8 characters.');
    if (isReset && resetToken.trim() && password.length < 8) return setError('Use a new password with at least 8 characters.');
    if ((isRegister || (isReset && resetToken.trim())) && password !== confirmPassword) return setError('Passwords do not match.');
    setSubmitting(true);
    try {
      if (isReset) {
        if (!resetToken.trim()) {
          const response = await apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
          const data = await readJson<{ message?: string }>(response);
          if (!response.ok) throw new Error(data.message || 'Unable to request a password reset.');
          setInfo(data.message || 'If an account matches that email, password reset instructions have been prepared.');
          return;
        }
        const response = await apiFetch('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: resetToken.trim(), newPassword: password }) });
        const data = await readJson<{ message?: string }>(response);
        if (!response.ok) throw new Error(data.message || 'Unable to reset your password.');
        setResetToken('');
        setPassword('');
        setConfirmPassword('');
        setInfo(data.message || 'Your password has been reset. Sign in with your new password.');
        return;
      }
      const path = isRegister ? '/auth/register' : '/auth/login';
      const body = isRegister ? { name: name.trim(), email, password } : { email, password };
      const response = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
      const data = await readJson<{ message?: string; token?: string; user?: User }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to continue. Please try again.');
      onSuccess({ token: data.token || null, user: data.user ? { ...data.user, email: data.user.email || email.trim() } : null });
    } catch (err) {
      setError(errorMessage(err, 'Unable to continue. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalFrame labelledBy="auth-dialog-title" onClose={onClose}>
      <div className="detail-panel auth-panel">
        <button className="dialog-close" onClick={onClose} aria-label="Close sign in">{icon('close', 20)}</button>
        <span className="auth-icon">{icon('user', 22)}</span>
        <p className="overline">{isReset ? 'RESET PASSWORD' : isRegister ? 'NEW DRIVER ACCOUNT' : 'WELCOME BACK'}</p>
        <h2 id="auth-dialog-title">{isReset ? 'Forgot your password?' : isRegister ? 'Create your account' : 'Sign in to Parkwise'}</h2>
        <p className="auth-lead">{isReset
          ? (resetToken.trim()
            ? 'Choose a new password. The link from your email works once and expires shortly.'
            : 'Enter your account email and we will send a single-use reset link if email delivery is set up.')
          : 'Signed-in activity is used to personalise recommendations and demand-change alerts.'}</p>
        {!isReset && (
          <div className="auth-tabs" role="group" aria-label="Choose sign in or create account">
            <button type="button" className={!isRegister ? 'active' : ''} aria-pressed={!isRegister} onClick={() => onModeChange('login')}>Sign in</button>
            <button type="button" className={isRegister ? 'active' : ''} aria-pressed={isRegister} onClick={() => onModeChange('register')}>Create account</button>
          </div>
        )}
        <form className="auth-form" onSubmit={submit}>
          {isRegister && <>
            <label htmlFor="auth-name">Name</label>
            <input id="auth-name" autoComplete="name" value={name} onChange={event => setName(event.target.value)} placeholder="Your name" />
          </>}
          <label htmlFor="auth-email">Email</label>
          <input id="auth-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" />
          {isReset && <>
            <label htmlFor="auth-reset-token">Reset code (filled in from the email link)</label>
            <input id="auth-reset-token" autoComplete="off" value={resetToken} onChange={event => setResetToken(event.target.value)} placeholder="Open the link in your email" />
          </>}
          {(!isReset || resetToken.trim()) && <>
            <label htmlFor="auth-password">{isReset ? 'New password' : 'Password'}</label>
            <input id="auth-password" type="password" autoComplete={isRegister || isReset ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" />
          </>}
          {(isRegister || (isReset && resetToken.trim())) && <>
            <label htmlFor="auth-confirm">Confirm password</label>
            <input id="auth-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Re-enter your password" />
          </>}
          {!isRegister && !isReset && (
            <button type="button" className="text-link forgot-link" onClick={() => onModeChange('reset')}>Forgot password?</button>
          )}
          {error && <p className="auth-error" role="alert">{error}</p>}
          {info && <p className="auth-info" role="status">{info}</p>}
          <button className="navigate-button" type="submit" disabled={submitting}>
            {submitting ? 'Please wait…' : isReset ? 'Reset password' : isRegister ? 'Create account' : 'Sign in'} {icon('arrow', 18)}
          </button>
        </form>
        {isReset && (
          <button type="button" className="text-link forgot-back" onClick={() => onModeChange('login')}>Back to sign in</button>
        )}
      </div>
    </ModalFrame>
  );
}

const SITUATION_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'traffic', label: 'Slow traffic nearby' },
  { id: 'entrance_queue', label: 'Queue at the entrance' },
  { id: 'lot_closed', label: 'Part of the lot looks closed' },
  { id: 'other', label: 'Something else' }
];

function SituationReportForm({ mallId, token, onReported }: { mallId: number; token: string | null; onReported: (note: SituationNote, message: string) => void }) {
  const [kind, setKind] = useState('traffic');
  const [detail, setDetail] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    setKind('traffic');
    setDetail('');
    setError('');
  }, [mallId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!token) return setError('Sign in to share a note.');
    if (kind === 'other' && detail.trim().length < 8) return setError('Add a short note (at least 8 characters).');
    setSending(true);
    try {
      const response = await apiFetch(`/malls/${mallId}/reports`, { method: 'POST', body: JSON.stringify({ kind, detail: detail.trim() }) }, token);
      const data = await readJson<{ message?: string; report?: SituationNote }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to send this note.');
      if (data.report) onReported(data.report, data.message || 'Thanks. This note does not change crowding risk.');
      setDetail('');
      setKind('traffic');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <form className="situation-form" onSubmit={submit}>
      <h3>What is it like there now?</h3>
      <p>Optional. Other drivers see this for about 45 minutes. It does not change crowding risk.</p>
      <label htmlFor="situation-kind">What did you notice?</label>
      <select id="situation-kind" value={kind} onChange={event => setKind(event.target.value)}>
        {SITUATION_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
      <label htmlFor="situation-detail">{kind === 'other' ? 'Short note' : 'Optional extra detail'}</label>
      <input id="situation-detail" maxLength={180} value={detail} onChange={event => setDetail(event.target.value)} placeholder={kind === 'other' ? 'For example, ambulance queue on Jalan Lagoon Selatan' : 'Optional'} />
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="secondary-action" type="submit" disabled={sending}>{sending ? 'Sending…' : 'Share note'}</button>
    </form>
  );
}

function ProfilePage({ user, token, malls, onUpdated, onNotice, onSignedOutEverywhere }: { user: User; token: string | null; malls: Mall[]; onUpdated: (session: Session) => void; onNotice: (notice: string) => void; onSignedOutEverywhere: () => void }) {
  const [name, setName] = useState(user.name || '');
  const [usualMallId, setUsualMallId] = useState(user.usualMallId ? String(user.usualMallId) : '');
  const [preferredMaxCost, setPreferredMaxCost] = useState(user.preferredMaxCost != null ? String(user.preferredMaxCost) : '');
  const [preferredMaxDistanceKm, setPreferredMaxDistanceKm] = useState(user.preferredMaxDistanceKm != null ? String(user.preferredMaxDistanceKm) : '');
  const [preferLowCrowding, setPreferLowCrowding] = useState(Boolean(user.preferLowCrowding));
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [signOutAllError, setSignOutAllError] = useState('');
  const [signingOutAll, setSigningOutAll] = useState(false);

  useEffect(() => {
    setName(user.name || '');
    setUsualMallId(user.usualMallId ? String(user.usualMallId) : '');
    setPreferredMaxCost(user.preferredMaxCost != null ? String(user.preferredMaxCost) : '');
    setPreferredMaxDistanceKm(user.preferredMaxDistanceKm != null ? String(user.preferredMaxDistanceKm) : '');
    setPreferLowCrowding(Boolean(user.preferLowCrowding));
  }, [user.name, user.usualMallId, user.preferredMaxCost, user.preferredMaxDistanceKm, user.preferLowCrowding]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setProfileError('');
    if (!name.trim()) return setProfileError('Enter your name.');
    setSavingProfile(true);
    try {
      const response = await apiFetch('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim(),
          usualMallId: usualMallId ? Number(usualMallId) : null,
          preferredMaxCost: preferredMaxCost === '' ? null : Number(preferredMaxCost),
          preferredMaxDistanceKm: preferredMaxDistanceKm === '' ? null : Number(preferredMaxDistanceKm),
          preferLowCrowding
        })
      }, token);
      const data = await readJson<{ message?: string; token?: string; user?: User }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to update your profile.');
      onUpdated({ token: data.token || token, user: data.user || user });
      onNotice(usualMallId ? 'Your usual car park and preferences were saved.' : 'Your profile was updated.');
    } catch (err) {
      setProfileError(errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError('');
    if (newPassword.length < 8) return setPasswordError('Use a new password with at least 8 characters.');
    if (newPassword !== confirmPassword) return setPasswordError('New passwords do not match.');
    setSavingPassword(true);
    try {
      const response = await apiFetch('/auth/password', { method: 'PATCH', body: JSON.stringify({ currentPassword, newPassword }) }, token);
      const data = await readJson<{ message?: string; token?: string; user?: User }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to change your password.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (data.token) onUpdated({ token: data.token, user: data.user ? { ...user, ...data.user } : user });
      onNotice('Your password was changed. Other signed-in devices have been signed out.');
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  }

  async function signOutEverywhere() {
    setSignOutAllError('');
    setSigningOutAll(true);
    try {
      const response = await apiFetch('/auth/logout-all', { method: 'POST' }, token);
      const data = await readJson<{ message?: string }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to sign out of all devices.');
      onSignedOutEverywhere();
    } catch (err) {
      setSignOutAllError(errorMessage(err));
      setSigningOutAll(false);
    }
  }

  return (
    <section className="account-page">
      <div className="section-heading">
        <div>
          <p className="overline">ACCOUNT</p>
          <h2>Profile and settings</h2>
        </div>
      </div>
      <div className="settings-grid">
        <form className="settings-card auth-form" onSubmit={saveProfile}>
          <h3>Profile</h3>
          <p className="settings-lead">Update the name shown on your account, and pin the car park you use most often so it shows first.</p>
          <label htmlFor="profile-name">Name</label>
          <input id="profile-name" value={name} onChange={event => setName(event.target.value)} autoComplete="name" />
          <label htmlFor="profile-email">Email</label>
          <input id="profile-email" value={user.email || ''} readOnly />
          <label htmlFor="profile-usual">Usual car park</label>
          <select id="profile-usual" value={usualMallId} onChange={event => setUsualMallId(event.target.value)}>
            <option value="">No usual car park</option>
            {malls.map(mall => <option key={mall.id} value={mall.id}>{mall.name}</option>)}
          </select>
          <p className="settings-lead">Optional preferences improve For You ranking. Leave blank to skip.</p>
          <label htmlFor="profile-max-cost">Preferred max cost (RM)</label>
          <input id="profile-max-cost" inputMode="decimal" value={preferredMaxCost} onChange={event => setPreferredMaxCost(event.target.value)} placeholder="e.g. 15" />
          <label htmlFor="profile-max-distance">Preferred max distance (km)</label>
          <input id="profile-max-distance" inputMode="decimal" value={preferredMaxDistanceKm} onChange={event => setPreferredMaxDistanceKm(event.target.value)} placeholder="e.g. 5" />
          <label className="checkbox-row" htmlFor="profile-low-crowding">
            <input id="profile-low-crowding" type="checkbox" checked={preferLowCrowding} onChange={event => setPreferLowCrowding(event.target.checked)} />
            Prefer lower crowding risk
          </label>
          <p className="settings-lead">Favourites stay in Saved. Crowding risk still comes from recent app use.</p>
          {profileError && <p className="auth-error" role="alert">{profileError}</p>}
          <button className="navigate-button" type="submit" disabled={savingProfile}>{savingProfile ? 'Saving…' : 'Save profile'} {icon('arrow', 18)}</button>
        </form>
        <form className="settings-card auth-form" onSubmit={savePassword}>
          <h3>Change password</h3>
          <p className="settings-lead">Use at least 8 characters for your new password.</p>
          <label htmlFor="current-password">Current password</label>
          <input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} />
          <label htmlFor="new-password">New password</label>
          <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} />
          <label htmlFor="confirm-password">Confirm new password</label>
          <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
          {passwordError && <p className="auth-error" role="alert">{passwordError}</p>}
          <button className="navigate-button" type="submit" disabled={savingPassword}>{savingPassword ? 'Updating…' : 'Update password'} {icon('arrow', 18)}</button>
        </form>
        <div className="settings-card auth-form">
          <h3>Signed-in devices</h3>
          <p className="settings-lead">Sign out of Parkwise on every device and browser, including this one.</p>
          {signOutAllError && <p className="auth-error" role="alert">{signOutAllError}</p>}
          <button className="secondary-action" type="button" disabled={signingOutAll} onClick={signOutEverywhere}>{signingOutAll ? 'Signing out…' : 'Sign out of all devices'}</button>
        </div>
      </div>
    </section>
  );
}

function NotificationsPage({ notifications, onOpen, onMarkAll }: { notifications: NotificationItem[]; onOpen: (item: NotificationItem) => void; onMarkAll: () => void }) {
  return (
    <section className="account-page">
      <div className="section-heading">
        <div>
          <p className="overline">ALERTS</p>
          <h2>Today’s parking-risk alerts</h2>
        </div>
        {notifications.some(isUnread) && <button type="button" className="text-link" onClick={onMarkAll}>Mark all as read</button>}
      </div>
      {!notifications.length && <div className="empty-state">No alerts yet. When a mall you use has an event today, we will warn you that parking may be harder to find.</div>}
      <div className="alert-list">
        {notifications.map(item => (
          <button type="button" className={`alert-row ${isUnread(item) ? 'unread' : ''}`} key={item.id} onClick={() => onOpen(item)}>
            <span className="alert-dot" aria-hidden="true"/>
            <span>
              <b>{item.message}</b>
              <small>{item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function formatTime(iso?: string | null) {
  if (!iso) return 'just now';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return 'just now';
  }
}

function DemandBreakdown({ demand }: { demand?: Mall['demand'] }) {
  const counts = demand?.counts;
  if (!counts) return null;
  const rows: Array<[string, number | undefined, number]> = [
    ['Unique searches', counts.searches, 2],
    ['Unique views', counts.views, 3],
    ['Unique navigation', counts.navigationRequests, 7],
    ['Unique favourites', counts.favourites, 1]
  ];
  const trip = demand.tripPressure;
  return (
    <div className="demand-breakdown">
      <p className="freshness">Last 1 hour · unique users with time decay · {formatTime(demand.calculatedAt)} · {confidenceHintText(demand)}</p>
      <p className="breakdown-title">Why this crowding-risk score?</p>
      <ul>
        {rows.map(([label, value, weight]) => (
          <li key={label}>
            <span>{label}</span>
            <span className="breakdown-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Number(value) * 12)}%` }} /></span>
            <b>{Number(value || 0).toFixed(1)} × {weight}</b>
          </li>
        ))}
      </ul>
      {trip && (
        <ul>
          <li><span>Heading there now</span><b>+{trip.inbound || 0} × 8</b></li>
          <li><span>Arrived in last 2 hours</span><b>+{trip.occupying || 0} × 5</b></li>
          <li><span>Cancelled in last 1 hour</span><b>−{trip.cancelled || 0} × 4</b></li>
        </ul>
      )}
      <small>Score = unique decayed interest + trip pressure, capped at 100. Repeat clicks from the same person do not keep adding. This is crowding risk, not empty bays.</small>
    </div>
  );
}

function HorizonTabs({ horizon, onChange, hasTrip }: { horizon: number; onChange: (value: number) => void; hasTrip: boolean }) {
  const options: Array<[number, string]> = [[0, 'Now'], [1, 'In 1 hour'], [2, hasTrip ? 'My trip (~2h)' : 'In 2 hours']];
  return (
    <div className="horizon-tabs" role="tablist" aria-label="Forecast horizon">
      {options.map(([value, label]) => (
        <button type="button" key={value} className={horizon === value ? 'active' : ''} onClick={() => onChange(value)}>{label}</button>
      ))}
    </div>
  );
}

function LeaveDecisionCard({
  demand,
  recommendation,
  alternative,
  onOpenAlternative
}: {
  demand?: Mall['demand'];
  recommendation?: string;
  alternative?: Mall | null;
  onOpenAlternative: (id: number) => void;
}) {
  const decision = demand?.decision;
  if (!decision) return null;
  return (
    <div className={`leave-decision-card ${decision.action}`}>
      <div className="leave-decision-main">
        <p className="overline">LEAVE-HOME DECISION</p>
        <b>{decision.label}</b>
        {decision.timingHint && <p className="leave-timing">{decision.timingHint}</p>}
        <p>{decision.text}</p>
        <small>{confidenceHintText(demand)}</small>
      </div>
      {recommendation && <p className="leave-decision-why">{recommendation}</p>}
      {alternative && (
        <button type="button" className="leave-decision-alt" onClick={() => onOpenAlternative(alternative.id)}>
          <span>
            <strong>Try {alternative.name}</strong>
            {alternative.distanceKm != null && <em> · {alternative.distanceKm} km</em>}
          </span>
          <span className={demandClass(alternative.demand?.level)}>
            <i /> {alternative.demand?.label || 'Crowding risk'} · {scoreOutOf(alternative.demand?.score)}
          </span>
          {(alternative.reasons?.[0]) && <small>{alternative.reasons[0]}</small>}
        </button>
      )}
    </div>
  );
}

function AlternativeList({
  alternatives = [],
  compareIds = [],
  onOpen,
  onCompare
}: {
  alternatives?: Mall[];
  compareIds?: number[];
  onOpen: (id: number) => void;
  onCompare?: (mall: Mall) => void;
}) {
  return (
    <div className="alt-list">
      <h3>Nearby Alternatives</h3>
      {!alternatives.length ? (
        <p className="empty-state compact-empty">No nearby alternatives are available for this car park right now.</p>
      ) : (
        alternatives.map(mall => (
          <article className="alt-card compact-alt" key={mall.id}>
            <div className="alt-card-head">
              <b>{mall.name}</b>
              {mall.distanceKm != null && <span className="alt-distance">{mall.distanceKm} km away</span>}
            </div>
            <EstimatedCrowdingBlock compact demand={mall.demand} />
            {(mall.structuredRate?.summary || parkingRate(mall)) && (
              <RateBlock rate={mall.structuredRate?.summary || parkingRate(mall)} className="card-rate compact" />
            )}
            {(mall.reasons?.[0]) && <p className="alt-reason">{mall.reasons[0]}</p>}
            <div className="card-inline-actions">
              <button type="button" className="text-link" onClick={() => onOpen(mall.id)}>View Details {icon('arrow', 16)}</button>
              {onCompare && (
                <button type="button" className="text-link" onClick={() => onCompare(mall)}>
                  {compareIds.includes(mall.id) ? 'Remove from compare' : 'Compare'}
                </button>
              )}
            </div>
          </article>
        ))
      )}
    </div>
  );
}

function TripFeedbackCard({
  stage,
  onHelpful,
  onNotHelpful
}: {
  stage: 'navigated' | 'arrived';
  onHelpful: () => void;
  onNotHelpful: () => void;
}) {
  return (
    <div className="trip-feedback" role="group" aria-label="Trip feedback">
      <p className="overline">QUICK CHECK</p>
      <b>{stage === 'arrived' ? 'Did the guidance help you park?' : 'Was this leave-home advice helpful?'}</b>
      <p>{stage === 'arrived'
        ? 'Your answer helps the feedback chapter. You can also leave a short situation note below.'
        : 'One tap is enough — this stays local for your demo feedback.'}</p>
      <div className="trip-feedback-actions">
        <button type="button" className="navigate-button" onClick={onHelpful}>Yes, helpful</button>
        <button type="button" className="secondary-action" onClick={onNotHelpful}>Not really</button>
      </div>
    </div>
  );
}

function NearbyParkingMap({ term, place, parking, malls, loading, message, chosenId, onChoose, onMapPlaceSelect, showMore = false, onToggleMore }: {
  term: string;
  place: MapPlace | null;
  parking: NearbyParkingPlace[];
  malls: Mall[];
  loading: boolean;
  message: string;
  chosenId: string | null;
  onChoose: (place: NearbyParkingPlace) => void;
  onMapPlaceSelect: (place: MapPlacePick) => void;
  showMore?: boolean;
  onToggleMore?: () => void;
}) {
  const pin = parking.find(item => item.id === chosenId) || place;
  const latitude = Number(pin?.latitude);
  const longitude = Number(pin?.longitude);
  const hasPin = Number.isFinite(latitude) && Number.isFinite(longitude);
  return (
    <section className="parking-map" id="parking-map" aria-label="Explore Nearby Parking">
      <div className="section-heading">
        <div>
          <p className="overline">NEARBY PARKING &amp; LIVE TRAFFIC</p>
          <h2>Explore Nearby Parking</h2>
        </div>
        <p>{term
          ? `Showing live road traffic and nearby parking within 1.5 km of “${term}”. Select any option for compact details.`
          : 'Search a destination above, or click a mall icon on the map, to discover nearby parking options.'}</p>
      </div>
      <ul className="traffic-legend" aria-label="Traffic colours">
        <li><i className="traffic-green" /> Green, moving</li>
        <li><i className="traffic-orange" /> Orange, slow</li>
        <li><i className="traffic-red" /> Red, heavy</li>
        <li><i className="traffic-dark" /> Dark red, stopped</li>
      </ul>
      <p className="traffic-note">Road colours show Google’s live traffic layer. Estimated Crowding Risk on matched car parks comes from recent Parkwise activity, not vacant bay counts.</p>
      <div className="parking-map-layout">
        <div className="parking-map-frame">
          <GoogleTrafficMap
            latitude={hasPin ? latitude : 3.139}
            longitude={hasPin ? longitude : 101.6869}
            zoom={hasPin ? 15 : 12}
            showMarker={hasPin}
            title={term ? `Live traffic near ${term}` : 'Live traffic in Klang Valley'}
            onPlaceSelect={onMapPlaceSelect}
          />
        </div>
        <div className="parking-map-list">
          {loading && <p className="empty-state">Finding nearby parking…</p>}
          {!loading && message && <p className="empty-state">{message}</p>}
          {!loading && !message && term && !parking.length && <p className="empty-state">Google found no parking within 1.5 km of that place.</p>}
          {!loading && !term && <p className="empty-state">Search a place such as Suria KLCC, or click a mall icon on the map. Nearby parking options will appear here.</p>}
          {!loading && (
            <SeeMoreList
              items={parking}
              previewCount={3}
              expanded={showMore}
              onToggle={() => onToggleMore?.()}
              renderItem={(item) => {
                const matched = resolveMatchedMall(item, malls);
                const rateSummary = item.rate || matched?.structuredRate?.summary || (matched ? parkingRate(matched) : '');
                return (
                  <div className={`map-choice ${item.id === chosenId ? 'selected' : ''} ${item.isPrimary ? 'primary' : ''}`} key={item.id}>
                    <div className="map-choice-top">
                      {item.isPrimary && <em className="map-choice-badge">This place</em>}
                      {matched && (
                        <span className={demandClass(matched.demand.level)}>
                          <i /> {matched.demand.label}{hasScore(matched.demand.score) ? ` · ${matched.demand.score}/100` : ''}
                        </span>
                      )}
                    </div>
                    <button type="button" className="map-choice-select" onClick={() => onChoose(item)}>
                      <b>{item.name}</b>
                      <small>
                        {item.address}
                        {item.isPrimary ? ' · destination parking' : item.distanceKm != null ? ` · Straight-line ${item.distanceKm} km` : ''}
                      </small>
                      {rateSummary
                        ? <RateBlock rate={rateSummary} className="map-choice-rate known" />
                        : <div className="rate-block map-choice-rate unknown"><span className="rate-block-label">Rate</span><ul className="rate-block-lines"><li>Rate not available</li></ul></div>}
                    </button>
                    <div className="map-choice-actions">
                      <button type="button" className="secondary-action compact-btn" onClick={() => onChoose(item)}>
                        View Details
                      </button>
                      <button
                        type="button"
                        className="map-choice-navigate"
                        onClick={() => openMaps(mapsDirectionsUrl(item))}
                      >
                        Navigate {icon('arrow', 15)}
                      </button>
                    </div>
                  </div>
                );
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function CurrentTripPanel({ trip, onView, onNavigate, onArrive, onCancel }: { trip: Trip | null; onView: (id: number) => void; onNavigate: (trip: Trip) => void; onArrive: (trip: Trip) => void; onCancel: (trip: Trip) => void }) {
  if (!trip) return null;
  const arrived = trip.status === 'ARRIVED';
  return (
    <section className="current-trip" aria-live="polite">
      <div className="section-heading">
        <div>
          <p className="overline">CURRENT TRIP</p>
          <h2>{trip.mallName}</h2>
        </div>
        {trip.demand && <span className={demandClass(trip.demand.level)}><i/> {trip.demand.label}</span>}
      </div>
      <ol className="trip-steps">
        <li className="done"><span>1</span> Trip planned</li>
        <li className={trip.status === 'NAVIGATING' || arrived ? 'done' : ''}><span>2</span> Navigation started</li>
        <li className={arrived ? 'done' : ''}><span>3</span> {arrived ? `Arrival confirmed${trip.arrivedAt ? ` at ${formatTime(trip.arrivedAt)}` : ''}` : 'Arrival not confirmed'}</li>
      </ol>
              <p className="cold-start">This is a user-confirmed trip record. After about 2 hours it stops adding crowding risk. It is not proof that a parking bay is occupied.</p>
      <div className="trip-actions">
        <button type="button" className="secondary-action" onClick={() => onView(trip.mallId)}>View mall</button>
        {trip.status === 'PLANNING' && <button type="button" className="navigate-button" onClick={() => onNavigate(trip)}>Start navigation {icon('arrow', 18)}</button>}
        {trip.status === 'NAVIGATING' && <button type="button" className="navigate-button" onClick={() => onArrive(trip)}>I've arrived {icon('check', 18)}</button>}
        {trip.status !== 'ARRIVED' && <button type="button" className="text-link" onClick={() => onCancel(trip)}>Cancel trip</button>}
      </div>
    </section>
  );
}

function tripWhen(trip: Trip) {
  if (trip.status === 'ARRIVED' && trip.arrivedAt) return `Arrived ${new Date(trip.arrivedAt).toLocaleString()}`;
  if (trip.status === 'CANCELLED' && trip.cancelledAt) return `Cancelled ${new Date(trip.cancelledAt).toLocaleString()}`;
  if (trip.navigationAt) return `Navigation ${new Date(trip.navigationAt).toLocaleString()}`;
  if (trip.plannedAt) return `Planned ${new Date(trip.plannedAt).toLocaleString()}`;
  return trip.status;
}

function TripHistoryPage({ token, onOpen }: { token: string | null; onOpen: (id: number) => void }) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const query = filter === 'all' ? '' : `?status=${filter}`;
    apiFetch(`/trips${query}`, {}, token)
      .then(response => readJson<{ trips?: Trip[]; message?: string }>(response).then(data => ({ response, data })))
      .then(({ response, data }) => {
        if (cancelled) return;
        if (!response.ok) throw new Error(data.message || 'Could not load trip history.');
        setTrips(Array.isArray(data.trips) ? data.trips : []);
        setError('');
      })
      .catch(err => {
        if (!cancelled) setError(errorMessage(err, 'Could not load trip history.'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, filter]);
  return (
    <section className="account-page">
      <div className="section-heading">
        <div>
          <p className="overline">TRIP HISTORY</p>
          <h2>Plans you started, arrived, or cancelled.</h2>
        </div>
        <label className="trip-filter">
          <span className="sr-only">Filter trips</span>
          <select value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="all">All trips</option>
            <option value="ARRIVED">Arrived</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="PLANNING">Planning</option>
            <option value="NAVIGATING">Navigating</option>
          </select>
        </label>
      </div>
      <p className="cold-start">History is your confirmed trip record. It is not GPS proof that you parked, and it does not change crowding risk by itself.</p>
      {loading && <p className="empty-state">Loading trip history…</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!loading && !error && !trips.length && <p className="empty-state">No trips yet. Plan a trip from a car park to start a history.</p>}
      <div className="trip-history-list">
        {trips.map(trip => (
          <article className="trip-history-card" key={trip.id}>
            <div>
              <em className={`trip-status ${String(trip.status).toLowerCase()}`}>{trip.status}</em>
              <h3>{trip.mallName}</h3>
              <p>{trip.city || trip.address || 'Klang Valley'}</p>
              <small>{tripWhen(trip)}</small>
            </div>
            <button type="button" className="secondary-action" onClick={() => onOpen(trip.mallId)}>View car park</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function App() {
  const [malls, setMalls] = useState<Mall[]>([]);
  const [mallsError, setMallsError] = useState('');
  const [searchHits, setSearchHits] = useState<Mall[] | null>(null);
  const [searchedPlace, setSearchedPlace] = useState<MapPlace | null>(null);
  const [googleParking, setGoogleParking] = useState<NearbyParkingPlace[]>([]);
  const [parkingMessage, setParkingMessage] = useState('');
  const [parkingLoading, setParkingLoading] = useState(false);
  const [chosenParkingId, setChosenParkingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [mapTerm, setMapTerm] = useState('');
  const [showAllMalls, setShowAllMalls] = useState(false);
  const [selected, setSelected] = useState<Mall | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedIds, setSavedIds] = useState<number[]>([]);
  const [savedMalls, setSavedMalls] = useState<Mall[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState<Session>(loadSession);
  const [authMode, setAuthMode] = useState<AuthMode | null>(
    linkedResetToken ? 'reset' : captureScreen === 'login' ? 'login' : captureScreen === 'register' ? 'register' : null
  );
  const [menuOpen, setMenuOpen] = useState(captureScreen === 'profile-menu');
  const [alertsOpen, setAlertsOpen] = useState(captureScreen === 'notif-menu');
  const [view, setView] = useState<AppView>(
    captureScreen === 'saved' ? 'saved'
      : captureScreen === 'alerts' ? 'notifications'
        : captureScreen === 'profile' ? 'profile'
          : 'home'
  );
  const [forYou, setForYou] = useState({ personalised: false, recommendations: [] as Mall[], hasMore: false });
  const [popularMalls, setPopularMalls] = useState<Mall[]>([]);
  const [popularIsDemo, setPopularIsDemo] = useState(false);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareNames, setCompareNames] = useState<Record<number, string>>({});
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareDuration, setCompareDuration] = useState(120);
  const [compareItems, setCompareItems] = useState<CompareItem[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [showMoreForYou, setShowMoreForYou] = useState(false);
  const [showMorePopular, setShowMorePopular] = useState(false);
  const [showMoreFavourites, setShowMoreFavourites] = useState(false);
  const [showMoreNearby, setShowMoreNearby] = useState(false);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [showUpdates, setShowUpdates] = useState(true);
  const [showExplore, setShowExplore] = useState(true);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [userOrigin, setUserOrigin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState('');
  const [nearbyPopup, setNearbyPopup] = useState<NearbyParkingPlace | null>(null);
  const [nearbyEta, setNearbyEta] = useState<string | null>(null);
  const [nearbyAlternatives, setNearbyAlternatives] = useState<Mall[]>([]);
  const [nearbyAlternativesLoading, setNearbyAlternativesLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [tripConflict, setTripConflict] = useState<{ existing: Trip; mallId: number } | null>(null);
  const [tripFeedback, setTripFeedback] = useState<{ mallId: number; stage: 'navigated' | 'arrived' } | null>(null);
  const [forecastHorizon, setForecastHorizon] = useState(0);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [pendingView, setPendingView] = useState<AppView | null>(null);
  const pageLoadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const guideTriggerRef = useRef<HTMLButtonElement | null>(null);
  const token = session.token;
  const user = session.user;

  useEffect(() => () => {
    if (pageLoadTimer.current) clearTimeout(pageLoadTimer.current);
  }, []);

  function persistSession(next: Session) {
    saveSession(next);
    setSession(next);
    setMenuOpen(false);
  }

  function scrollToHomeSection(selector: string) {
    setMenuOpen(false);
    setAlertsOpen(false);
    if (view !== 'home') {
      setView('home');
      setPageLoading(false);
      setPendingView(null);
      window.setTimeout(() => {
        document.querySelector<HTMLElement>(selector)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      document.querySelector<HTMLElement>(selector)?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  function goTo(nextView: AppView) {
    setMenuOpen(false);
    setAlertsOpen(false);
    if (nextView === view && !pageLoading) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (prefersReducedMotion()) {
      setView(nextView);
      setPageLoading(false);
      setPendingView(null);
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    setPageLoading(true);
    setPendingView(nextView);
    if (pageLoadTimer.current) clearTimeout(pageLoadTimer.current);
    pageLoadTimer.current = setTimeout(() => {
      setView(nextView);
      setPageLoading(false);
      setPendingView(null);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }, 900);
  }

  function signOut() {
    persistSession({ token: null, user: null });
    setSelected(null);
    setSavedIds([]);
    setSavedMalls([]);
    setNotifications([]);
    setForYou({ personalised: false, recommendations: [], hasMore: false });
    setPopularMalls([]);
    setCompareIds([]);
    setActiveTrip(null);
    setTripConflict(null);
    setNotice('');
    setView('home');
    setAlertsOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;
  useEffect(() => {
    const expired = () => {
      if (!loadSession().token) return;
      signOutRef.current();
      setNotice('Your session has ended (for example, the password was changed). Please sign in again.');
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  }, []);

  useEffect(() => {
    if (!user || user.role === 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    setMallsError('');
    apiFetch('/malls', {}, token)
      .then(r => r.ok ? r.json() as Promise<Mall[]> : Promise.reject(new Error('Car parks could not be loaded.')))
      .then(setMalls)
      .catch(err => {
        setMalls([]);
        setMallsError(`${errorMessage(err, 'Car parks could not be loaded.')} Crowding risk is not shown rather than guessed — try again shortly.`);
      })
      .finally(() => setLoading(false));
    apiFetch('/saved', {}, token).then(r => r.ok ? r.json() : []).then(list => {
      const mallsList = Array.isArray(list) ? list as Mall[] : [];
      setSavedMalls(mallsList);
      setSavedIds(mallsList.map(mall => mall.id));
    }).catch(() => {});
    apiFetch('/malls/for-you', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      if (data?.recommendations) setForYou({
        personalised: Boolean(data.personalised),
        recommendations: data.recommendations,
        hasMore: Boolean(data.hasMore)
      });
    }).catch(() => {});
    apiFetch('/malls/popular?limit=12', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      if (Array.isArray(data?.items)) setPopularMalls(data.items);
      setPopularIsDemo(Boolean(data?.isDemo));
    }).catch(() => {});
    apiFetch('/trips/active', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      setActiveTrip(data?.trip || null);
    }).catch(() => {});
  }, [token, user]);

  useEffect(() => {
    if (!token || user?.role === 'admin') return undefined;
    let cancelled = false;
    async function loadNotifications() {
      try {
        const response = await apiFetch('/notifications', {}, token);
        if (!response.ok || cancelled) return;
        const list = await response.json();
        if (!cancelled) setNotifications(Array.isArray(list) ? list as NotificationItem[] : []);
      } catch { /* keep the last known list if the API is briefly unavailable */ }
    }
    loadNotifications();
    const timer = setInterval(loadNotifications, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [token]);

  const filteredMalls = useMemo(() => {
    if (searchHits) return searchHits;
    return malls.filter(mall => `${mall.name} ${mall.city}`.toLowerCase().includes(query.toLowerCase()));
  }, [malls, query, searchHits]);
  const searchingNow = Boolean(query.trim());
  const pinnedUsualId = usualId(user);
  const exploreMalls = useMemo(() => {
    const pinFirst = (list: Mall[]) => {
      if (!pinnedUsualId) return list;
      const usual = list.find(mall => mall.id === pinnedUsualId);
      if (!usual) return list;
      return [usual, ...list.filter(mall => mall.id !== pinnedUsualId)];
    };
    if (searchingNow || showAllMalls) return pinFirst(filteredMalls);
    const featured = FEATURED_MALL_NAMES.map(name => filteredMalls.find(mall => mall.name === name)).filter((mall): mall is Mall => Boolean(mall));
    const rest = filteredMalls.filter(mall => !featured.some(item => item.id === mall.id));
    return pinFirst([...featured, ...rest].slice(0, EXPLORE_PREVIEW));
  }, [filteredMalls, searchingNow, showAllMalls, pinnedUsualId]);
  const unreadCount = notifications.filter(isUnread).length;
  const previewAlerts = notifications.slice(0, 5);
  const personalPick = forYou.recommendations[0];

  function toggleCompare(mall: Mall) {
    setCompareIds((current) => {
      if (current.includes(mall.id)) return current.filter((id) => id !== mall.id);
      if (current.length >= 3) {
        setNotice('You can compare up to 3 car parks.');
        return current;
      }
      setCompareNames((names) => ({ ...names, [mall.id]: mall.name }));
      return [...current, mall.id];
    });
  }

  async function openCompare(durationOverride?: number) {
    if (compareIds.length < 2) return setNotice('Select at least 2 car parks to compare.');
    const duration = durationOverride ?? compareDuration;
    setCompareOpen(true);
    setCompareLoading(true);
    setCompareError('');
    try {
      const params = new URLSearchParams({
        mallIds: compareIds.join(','),
        durationMinutes: String(duration)
      });
      if (userOrigin) {
        params.set('originLat', String(userOrigin.latitude));
        params.set('originLng', String(userOrigin.longitude));
      }
      const response = await apiFetch(`/malls/compare?${params.toString()}`, {}, token);
      const data = await readJson<{ items?: CompareItem[]; message?: string }>(response);
      if (!response.ok) throw new Error(data.message || 'Comparison could not be loaded.');
      setCompareItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setCompareError(errorMessage(err, 'Comparison could not be loaded.'));
    } finally {
      setCompareLoading(false);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setLocationMessage('Location is not available in this browser.');
      return;
    }
    setLocationMessage('Getting your location…');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const origin = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        };
        setUserOrigin(origin);
        setLocationMessage('Using your current location.');
        await loadNearbyParking({
          latitude: origin.latitude,
          longitude: origin.longitude,
          name: 'My location'
        }, 'My location');
        setMapTerm('My location');
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) setLocationMessage('Location permission denied. Search a place instead.');
        else if (error.code === error.TIMEOUT) setLocationMessage('Location timed out. Try again or search a place.');
        else setLocationMessage('Location unavailable. Search a place instead.');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }

  async function openNearbyPopup(place: NearbyParkingPlace) {
    setNearbyPopup(place);
    setNearbyEta(null);
    const matched = resolveMatchedMall(place, malls);

    // Load real API alternatives for matched catalog malls, or distance-sorted real catalog malls for unmatched places.
    if (matched) {
      setNearbyAlternativesLoading(true);
      apiFetch(`/malls/${matched.id}`, {}, token)
        .then((res) => (res.ok ? readJson<Mall>(res) : null))
        .then((detail) => {
          const alts = Array.isArray(detail?.alternatives) ? detail!.alternatives : [];
          setNearbyAlternatives(alts);
        })
        .catch(() => setNearbyAlternatives([]))
        .finally(() => setNearbyAlternativesLoading(false));
    } else {
      const distanceAlts = malls
        .filter((m) => Number.isFinite(Number(m.latitude)) && Number.isFinite(Number(m.longitude)))
        .map((m) => ({
          ...m,
          distanceKm: haversineKm(place.latitude, place.longitude, Number(m.latitude), Number(m.longitude))
        }))
        .filter((m) => m.distanceKm <= 10)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 3);
      setNearbyAlternatives(distanceAlts);
      setNearbyAlternativesLoading(false);
    }

    if (!userOrigin && !(Number.isFinite(searchedPlace?.latitude) && Number.isFinite(searchedPlace?.longitude))) return;
    const origin = userOrigin || {
      latitude: Number(searchedPlace?.latitude),
      longitude: Number(searchedPlace?.longitude)
    };
    try {
      const response = await apiFetch('/places/route', {
        method: 'POST',
        body: JSON.stringify({
          originLat: origin.latitude,
          originLng: origin.longitude,
          destinationLat: place.latitude,
          destinationLng: place.longitude
        })
      }, token);
      const data = await readJson<{ etaLabel?: string | null; message?: string }>(response);
      setNearbyEta(data.etaLabel || data.message || 'ETA unavailable');
    } catch {
      setNearbyEta('ETA unavailable');
    }
  }

  async function loadNearbyParking(body: { query?: string; latitude?: number; longitude?: number; name?: string; address?: string; placeId?: string }, label: string) {
    setParkingLoading(true);
    setParkingMessage('');
    setGoogleParking([]);
    setChosenParkingId(null);
    try {
      const response = await apiFetch('/places/nearby', { method: 'POST', body: JSON.stringify(body) }, token);
      const data = await readJson<{ place?: MapPlace; parking?: NearbyParkingPlace[]; message?: string }>(response);
      if (!response.ok) throw new Error(data.message || 'Nearby parking could not be loaded.');
      const nextPlace = data.place || null;
      const nextParking = Array.isArray(data.parking) ? data.parking : [];
      setSearchedPlace(nextPlace);
      setGoogleParking(nextParking);
      setChosenParkingId(nextParking[0]?.id || null);
      const term = nextPlace?.name || label;
      setMapTerm(term);
      return nextPlace;
    } catch (err) {
      setParkingMessage(errorMessage(err, 'Nearby parking could not be loaded.'));
      return null;
    } finally {
      setParkingLoading(false);
    }
  }

  async function recordCatalogSearch(value: string, noticeText: string) {
    const term = String(value || '').trim();
    if (!term) {
      setSearchHits(null);
      setShowAllMalls(false);
      return;
    }
    setSearching(true);
    try {
      const response = await apiFetch('/malls/search', { method: 'POST', body: JSON.stringify({ query: term }) }, token);
      const data = await readJson<Mall[] & { message?: string }>(response);
      if (!response.ok) throw new Error(data.message || 'Search could not be completed.');
      setSearchHits(Array.isArray(data) ? data : []);
      setNotice(noticeText);
      apiFetch('/malls/for-you', {}, token).then(r => r.ok ? r.json() : null).then(next => { if (next?.recommendations) setForYou(next); }).catch(() => {});
    } catch (err) {
      setNotice(errorMessage(err, 'Search could not be completed.'));
    } finally {
      setSearching(false);
    }
  }

  async function runSearch(term = query) {
    const value = String(term || '').trim();
    setQuery(value);
    setMapTerm(value);
    document.querySelector<HTMLElement>('#parking-map')?.scrollIntoView({ behavior: 'smooth' });
    setSearchedPlace(null);
    setGoogleParking([]);
    setChosenParkingId(null);
    setParkingMessage('');
    if (!value) {
      setSearchHits(null);
      setShowAllMalls(false);
      return;
    }
    const parkingRequest = loadNearbyParking({ query: value }, value);
    await recordCatalogSearch(
      value,
      `Search recorded for “${value}”. Nearby parking beside the map comes from Google. Crowding risk still comes from app use.`
    );
    await parkingRequest;
  }

  async function selectMapPlace(place: MapPlacePick) {
    document.querySelector<HTMLElement>('#parking-map')?.scrollIntoView({ behavior: 'smooth' });
    setSearchedPlace(place);
    setMapTerm(place.name || 'Selected place');
    setParkingMessage('');
    const nextPlace = await loadNearbyParking({
      latitude: place.latitude,
      longitude: place.longitude,
      name: place.name || 'Selected place',
      address: place.address || '',
      placeId: place.placeId,
      query: place.name || ''
    }, place.name || 'Selected place');
    const label = nextPlace?.name || place.name || 'Selected place';
    await recordCatalogSearch(
      label,
      `Pinned “${label}” on the map. Nearby parking is listed from Google. Crowding risk still comes from app use.`
    );
  }

  async function openMall(id: number) {
    const fallback = malls.find(mall => mall.id === id) || savedMalls.find(mall => mall.id === id);
    setShowMoreDetails(false);
    setShowAlternatives(false);
    setTripFeedback(current => (current && Number(current.mallId) === Number(id) ? current : null));
    try {
      const response = await apiFetch(`/malls/${id}`, {}, token);
      if (!response.ok) throw new Error();
      setSelected(await response.json());
      apiFetch(`/malls/${id}/interactions`, { method: 'POST', body: JSON.stringify({ type: 'view' }) }, token)
        .then(async (result) => {
          const data = await readJson<{ demand?: Mall['demand']; notification?: NotificationItem }>(result);
          const demand = data.demand;
          const notification = data.notification;
          if (demand) setSelected(current => current?.id === id ? { ...current, demand, recommendation: demandCopy[demand.level] || current.recommendation } : current);
          if (notification) setNotifications(items => [notification, ...items.filter(item => item.id !== notification.id)]);
        })
        .catch(() => {});
    } catch {
      // Show only what the directory already returned; parking details are not invented.
      if (fallback) setSelected({ ...fallback, recommendation: demandCopy[fallback.demand.level], parking: [] });
      setNotice('Full parking details could not be loaded. Showing the directory summary only — try again shortly.');
    }
  }

  async function toggleSaved(id: number) {
    const isSaved = savedIds.includes(id);
    setSavedIds(items => isSaved ? items.filter(item => item !== id) : [...items, id]);
    if (isSaved) setSavedMalls(items => items.filter(mall => mall.id !== id));
    else {
      const mall = malls.find(item => item.id === id);
      if (mall) setSavedMalls(items => items.some(item => item.id === id) ? items : [mall, ...items]);
    }
    try {
      const response = await apiFetch(`/saved/${id}`, { method: isSaved ? 'DELETE' : 'POST' }, token);
      if (!response.ok && response.status !== 204) throw new Error();
    } catch {
      setSavedIds(items => isSaved ? [...items, id] : items.filter(item => item !== id));
      setNotice('Could not update saved malls. Try again after the API is running.');
    }
  }

  function applyTrip(trip: Trip | null | undefined, extraNotice?: string) {
    setActiveTrip(trip?.status === 'CANCELLED' ? null : trip || null);
    if (extraNotice) setNotice(extraNotice);
    apiFetch('/malls/for-you', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      if (data?.recommendations) setForYou(data);
    }).catch(() => {});
  }

  async function planTrip(mallId: number, replace = false) {
    try {
      const response = await apiFetch('/trips', { method: 'POST', body: JSON.stringify({ mallId, replace }) }, token);
      const data = await readJson<{ message?: string; trip?: Trip }>(response);
      if (response.status === 409 && data.trip) {
        setTripConflict({ existing: data.trip, mallId });
        return;
      }
      if (!response.ok) throw new Error(data.message || 'Unable to plan this trip.');
      setTripConflict(null);
      applyTrip(data.trip, `Planned for this trip: ${data.trip?.mallName}. This records trip intention, not a favourite.`);
    } catch (err) {
      setNotice(errorMessage(err));
    }
  }

  useEffect(() => {
    if (!captureScreen || captureScreen === 'landing' || captureScreen === 'login' || !user) return undefined;
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      if (captureScreen === 'search') await runSearch('Pyramid');
      if (captureScreen === 'details') await openMall(1);
      if (captureScreen === 'trip') await planTrip(1, true);
      if (captureScreen === 'saved' && !savedIds.includes(1)) await toggleSaved(1);
      if (captureScreen === 'recommendations') {
        window.setTimeout(() => document.querySelector<HTMLElement>('#recommendations, .recommendation-strip')?.scrollIntoView({ behavior: 'auto', block: 'start' }), 400);
      }
    })();
    return () => { cancelled = true; };
  }, [user, captureScreen]);

  async function navigateTrip(trip = activeTrip) {
    if (!trip) return;
    try {
      const response = await apiFetch(`/trips/${trip.id}/navigate`, { method: 'POST' }, token);
      const data = await readJson<{ message?: string; trip?: Trip; notification?: NotificationItem; demand?: Mall['demand'] }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to start navigation.');
      applyTrip(data.trip, 'Navigation started in Parkwise. Google Maps opens for turn-by-turn directions.');
      setTripFeedback({ mallId: Number(trip.mallId), stage: 'navigated' });
      const place = selected?.id === trip.mallId ? selected : malls.find(mall => mall.id === trip.mallId) || savedMalls.find(mall => mall.id === trip.mallId) || { name: trip.mallName };
      openMaps(mapsDirectionsUrl(place));
      if (data.notification) {
        setNotifications(items => [data.notification!, ...items.filter(item => item.id !== data.notification!.id)]);
        setAlertsOpen(true);
      }
      if (data.demand) {
        const demand = data.demand;
        setSelected(current => current?.id === trip.mallId ? { ...current, demand } : current);
      }
    } catch (err) {
      setNotice(errorMessage(err));
    }
  }

  async function arriveTrip(trip = activeTrip) {
    if (!trip) return;
    try {
      const response = await apiFetch(`/trips/${trip.id}/arrive`, { method: 'POST' }, token);
      const data = await readJson<{ message?: string; trip?: Trip }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to confirm arrival.');
      applyTrip(data.trip, 'Arrival confirmed by you. This does not mean a parking bay is occupied.');
      setTripFeedback({ mallId: Number(trip.mallId), stage: 'arrived' });
    } catch (err) {
      setNotice(errorMessage(err));
    }
  }

  async function cancelTrip(trip = activeTrip) {
    if (!trip) return;
    try {
      const response = await apiFetch(`/trips/${trip.id}/cancel`, { method: 'POST' }, token);
      const data = await readJson<{ message?: string; trip?: Trip }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to cancel this trip.');
      applyTrip(null, 'Trip cancelled. It will not be treated as a completed visit.');
    } catch (err) {
      setNotice(errorMessage(err));
    }
  }

  async function markRead(id: number) {
    setNotifications(items => items.map(item => item.id === id ? { ...item, isRead: true } : item));
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }, token).catch(() => {});
  }

  async function markAllRead() {
    setNotifications(items => items.map(item => ({ ...item, isRead: true })));
    await apiFetch('/notifications/read-all', { method: 'PATCH' }, token).catch(() => {});
  }

  async function openNotification(item: NotificationItem) {
    await markRead(item.id);
    setAlertsOpen(false);
    if (item.mallId) await openMall(item.mallId);
  }

  function handleAuthSuccess(next: Session) {
    persistSession(next);
    setAuthMode(null);
    setView(next.user?.role === 'admin' ? 'dashboard' : 'home');
    setNotice(next.user?.name ? `Signed in as ${next.user.name}.` : 'You are signed in.');
  }

  if (user?.role === 'admin') {
    return (
      <AdminApp
        user={user}
        token={token}
        notice={notice}
        onNotice={setNotice}
        onSignOut={signOut}
        onUpdated={persistSession}
        initialView={
          captureScreen === 'analytics' || captureScreen === 'demand' ? 'demand'
            : captureScreen === 'interactions' ? 'interactions'
              : captureScreen === 'admin-trips' ? 'trips'
                : captureScreen === 'admin-malls' ? 'malls'
                  : captureScreen === 'parking' ? 'parking'
                    : captureScreen === 'admin-rates' ? 'rates'
                    : captureScreen === 'events' ? 'events'
                      : captureScreen === 'users' ? 'users'
                        : captureScreen === 'admin-profile' ? 'profile'
                          : captureScreen === 'mall-insight' ? 'mall'
                            : 'dashboard'
        }
      />
    );
  }

  const bestChoice = personalPick || [...malls].filter(mall => hasScore(mall.demand.score)).sort((a, b) => Number(a.demand.score) - Number(b.demand.score))[0];
  const shellNav = (
    <nav className="topbar" aria-label="Primary navigation">
      <a className="brand" href="#home" onClick={() => goTo('home')}><span>{icon('car', 22)}</span>Parkwise</a>
      <div className="nav-links">
        {user ? (
          <>
            <button type="button" className={view === 'home' ? 'active' : ''} onClick={() => goTo('home')}>Explore</button>
            <button type="button" onClick={() => scrollToHomeSection('#parking-map')}>Nearby Parking</button>
            <button type="button" onClick={() => scrollToHomeSection('#popular-parking')}>Popular Parking</button>
            <button type="button" onClick={() => scrollToHomeSection('#your-favourites')}>Your Favourites</button>
            <button type="button" className={view === 'trips' ? 'active' : ''} onClick={() => goTo('trips')}>Trips</button>
            <button type="button" className={view === 'notifications' ? 'active' : ''} onClick={() => goTo('notifications')}>Alerts</button>
          </>
        ) : <a href="#how-it-works">How it works</a>}
      </div>
      {user ? (
        <div className="header-tools">
          <div className="account-menu">
            <button type="button" className={`bell-button ${unreadCount ? 'has-unread' : ''}`} aria-expanded={alertsOpen} aria-label={unreadCount ? `Notifications, ${unreadCount > 9 ? '9+' : unreadCount} unread` : 'Notifications'} onClick={() => { setAlertsOpen(open => !open); setMenuOpen(false); }}>
              {icon('bell', 18)}
              {unreadCount > 0 && <span className="badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </button>
            {alertsOpen && (
              <div className="account-dropdown alerts-dropdown">
                <p className="dropdown-head"><b>Notifications</b><small>{unreadCount ? `${unreadCount} unread` : 'You are up to date'}</small></p>
                <div className="alerts-list">
                  {previewAlerts.length ? previewAlerts.map(item => (
                    <button type="button" className={`dropdown-item ${isUnread(item) ? 'unread' : ''}`} key={item.id} onClick={() => openNotification(item)}>{item.message}</button>
                  )) : <p className="empty-alerts">No alerts yet.</p>}
                </div>
                <button type="button" className="dropdown-footer" onClick={() => goTo('notifications')}>View all alerts</button>
              </div>
            )}
          </div>
          <button
            ref={guideTriggerRef}
            type="button"
            className="guide-button"
            aria-label="User Guide"
            title="User Guide"
            onClick={() => { setGuideOpen(true); setMenuOpen(false); setAlertsOpen(false); }}
          >
            {icon('help', 18)}
            <span className="guide-label">User Guide</span>
          </button>
          <div className="account-menu">
            <button className="profile-button" aria-expanded={menuOpen} aria-label={`${initials(user.name)}, account menu for ${user.name}`} onClick={() => { setMenuOpen(open => !open); setAlertsOpen(false); }}>{initials(user.name)}</button>
            {menuOpen && (
              <div className="account-dropdown">
                <p><b>{user.name}</b><small>{user.email || user.role}</small></p>
                <button type="button" onClick={() => goTo('profile')}>Profile and settings</button>
                <button type="button" onClick={() => goTo('saved')}>Saved malls</button>
                <button type="button" onClick={() => goTo('trips')}>Trip history</button>
                <button type="button" onClick={() => goTo('notifications')}>Alerts</button>
                <button type="button" onClick={signOut}>Sign out</button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="auth-nav">
          <button type="button" className="text-link" onClick={() => setAuthMode('login')}>Sign in</button>
          <button type="button" className="create-account" onClick={() => setAuthMode('register')}>Create account</button>
        </div>
      )}
    </nav>
  );

  if (!user) {
    return <div className="app-shell">
      {shellNav}
      <main id="home" className="page-view">
        {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
        <section className="hero">
          <div className="hero-copy">
            <p className="hero-brand">Park<span>wise</span></p>
            <h1>Leave when the lot is quieter.</h1>
            <p className="hero-description">Crowding risk for Klang Valley car parks from recent app use — so you can go now, wait, or try another place nearby.</p>
            <div className="hero-actions">
              <button type="button" className="primary-action" onClick={() => setAuthMode('login')}>Sign in {icon('arrow', 18)}</button>
              <button type="button" className="ghost-action" onClick={() => setAuthMode('register')}>Create account</button>
            </div>
          </div>
          <HeroArt />
        </section>
        <section className="how-section landing-how" id="how-it-works">
          <div className="how-title"><p className="overline">HOW IT WORKS</p><h2>Guidance without pretending to count empty bays.</h2></div>
          <div className="steps">
            <div className="step-card"><b>01</b><h3>We observe unique interest</h3><p>Searches, views, and navigation from the last hour are counted once per person and decay as they get older.</p></div>
            <div className="step-card"><b>02</b><h3>Trips can raise or lower risk</h3><p>People heading there now add crowding risk. Cancelling, or arriving more than two hours ago, lets the score fall again.</p></div>
            <div className="step-card"><b>03</b><h3>You get a leave-home decision</h3><p>Go now, wait, or try another nearby car park. This is crowding risk, not a promise of an empty bay.</p></div>
          </div>
        </section>
      </main>
      <footer><a className="brand" href="#home"><span>{icon('car', 20)}</span>Parkwise</a><p>Sign in to view mall parking information and demand estimates.</p><span>© 2026 Parkwise</span></footer>
      {authMode && <AuthDialog mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} onSuccess={handleAuthSuccess} initialResetToken={linkedResetToken} />}
    </div>;
  }

  return <div className="app-shell">
    {shellNav}
    <main id="home">
      {view === 'home' && <div className="page-view" key="home">
        <section className="hero hero-signed-in">
          <div className="hero-copy">
            <p className="hero-brand">Park<span>wise</span></p>
            <h1>Choose a better time to park.</h1>
            <p className="hero-description">See Estimated Crowding Risk before you leave — go now, wait, or try another nearby Klang Valley car park. Not a live bay count.</p>
          </div>
          <HeroArt />
        </section>
        <section className="planner" aria-label="Find Your Parking">
          <div className="planner-header">
            <span className="planner-icon">{icon('search', 20)}</span>
            <div>
              <h2>Find Your Parking</h2>
              <p className="planner-subtitle">Search for a destination and discover nearby parking options.</p>
            </div>
          </div>
          <div className="planner-controls">
            <form className="search-box" onSubmit={event => { event.preventDefault(); runSearch(); }}>
              <label className="sr-only" htmlFor="mall-search">Search destination or location</label>
              {icon('search', 19)}
              <input id="mall-search" value={query} onChange={event => { setQuery(event.target.value); setSearchHits(null); }} placeholder="Search destination or location"/>
              <button type="submit" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
            </form>
            <div className="quick-links"><span>Shortcuts:</span>{['Suria KLCC', 'Pavilion', 'Mid Valley', '1 Utama', 'Pyramid', 'Puchong', 'Shah Alam', 'Sentral'].map(place => <button type="button" key={place} onClick={() => runSearch(place)}>{place}</button>)}</div>
            <div className="location-actions">
              <button type="button" className="secondary-action" onClick={useMyLocation}>Use my location</button>
              {query.trim() && (
                <button type="button" className="maps-nearby" onClick={() => openMaps(mapsNearbyParkingUrl(query.trim()))}>
                  Find parking near “{query.trim()}” on Google Maps {icon('arrow', 16)}
                </button>
              )}
            </div>
            {locationMessage && <p className="location-note">{locationMessage}</p>}
          </div>
        </section>
        {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
        <CurrentTripPanel trip={activeTrip} onView={openMall} onNavigate={navigateTrip} onArrive={arriveTrip} onCancel={cancelTrip} />
        <NearbyParkingMap
          term={mapTerm}
          place={searchedPlace}
          parking={googleParking}
          malls={malls}
          loading={parkingLoading}
          message={parkingMessage}
          chosenId={chosenParkingId}
          onChoose={place => { setChosenParkingId(place.id); openNearbyPopup(place); }}
          onMapPlaceSelect={selectMapPlace}
          showMore={showMoreNearby}
          onToggleMore={() => setShowMoreNearby(open => !open)}
        />
        {nearbyPopup && (
          <NearbyPlacePopup
            place={{ ...nearbyPopup, etaLabel: nearbyEta }}
            matchedMall={resolveMatchedMall(nearbyPopup, malls)}
            saved={(() => {
              const matched = resolveMatchedMall(nearbyPopup, malls);
              return matched ? savedIds.includes(matched.id) : false;
            })()}
            compared={(() => {
              const matched = resolveMatchedMall(nearbyPopup, malls);
              return matched ? compareIds.includes(matched.id) : false;
            })()}
            alternatives={nearbyAlternatives}
            alternativesLoading={nearbyAlternativesLoading}
            onClose={() => setNearbyPopup(null)}
            onNavigate={() => openMaps(mapsDirectionsUrl(nearbyPopup))}
            onToggleSaved={toggleSaved}
            onCompare={toggleCompare}
            onOpenMall={openMall}
          />
        )}
        <section className="preferences-section" id="parking-preferences" aria-label="Your Parking Preferences">
          <div className="preferences-head">
            <div>
              <p className="overline">PREFERENCES</p>
              <h2>Your Parking Preferences</h2>
            </div>
            <button type="button" className="secondary-action" onClick={() => setPreferencesOpen(true)}>
              Manage Preferences
            </button>
          </div>
          <div className="preferences-summary">
            <div className="preference-pill">
              <small>Max parking cost</small>
              <b>{user.preferredMaxCost != null ? `RM ${user.preferredMaxCost}` : 'Not set'}</b>
            </div>
            <div className="preference-pill">
              <small>Max travel distance</small>
              <b>{user.preferredMaxDistanceKm != null ? `${user.preferredMaxDistanceKm} km` : 'Not set'}</b>
            </div>
            <div className="preference-pill">
              <small>Crowding preference</small>
              <b>{user.preferLowCrowding ? 'Prefer less crowded' : 'No preference'}</b>
            </div>
            <div className="preference-pill">
              <small>Usual car park</small>
              <b>{user.usualMallName || 'Not set'}</b>
            </div>
          </div>
        </section>
        <section className="recommendation-strip compact-strip">
          <div>
            <p className="overline">{forYou.personalised ? 'TOP SUGGESTION' : 'CROWDING-RISK SUGGESTION'}</p>
            <h2>{bestChoice ? `${bestChoice.name} is the better choice for this trip.` : 'Find a quieter parking option.'}</h2>
            <p>{pinnedUsualId && bestChoice && bestChoice.id === pinnedUsualId
              ? `${bestChoice.name} is pinned as your usual car park. Estimated Crowding Risk still comes from recent app activity.`
              : forYou.personalised
                ? `${bestChoice?.name || 'This car park'} is ranked from your preferences, recent activity, and current parking conditions${bestChoice?.decisionScore != null ? ` (score ${bestChoice.decisionScore}/100)` : ''}.`
                : 'Uses current crowding-risk estimates until you build personal activity or set preferences.'}</p>
          </div>
          {bestChoice && <button type="button" className="secondary-action" onClick={() => openMall(bestChoice.id)}>View Details {icon('arrow', 17)}</button>}
        </section>
        {forYou.recommendations.length > 0 && (
          <section className="for-you-section" id="recommendations">
            <div className="section-heading">
              <div>
                <p className="overline">FOR YOU</p>
                <h2>Recommended for You</h2>
              </div>
              <p>Parking suggestions based on your preferences, recent activity and current parking conditions.</p>
            </div>
            <div className="for-you-grid">
              <SeeMoreList
                items={forYou.recommendations}
                previewCount={3}
                expanded={showMoreForYou}
                onToggle={() => setShowMoreForYou(open => !open)}
                renderItem={(mall) => (
                  <article className="alt-card" key={mall.id}>
                    <div className="alt-card-badges">
                      {mall.id === pinnedUsualId && <em className="usual-inline">Your usual</em>}
                      {mall.highRiskFavourite && <em className="usual-inline">Favourite · high risk</em>}
                    </div>
                    <h3>{mall.name}</h3>
                    <p className="alt-card-location">
                      {icon('pin', 14)} {mall.city}
                      {mall.distanceKm != null ? ` · ${mall.distanceKm} km` : ''}
                    </p>
                    <EstimatedCrowdingBlock compact demand={mall.demand} />
                    {(mall.structuredRate?.summary || parkingRate(mall)) && (
                      <RateBlock rate={mall.structuredRate?.summary || parkingRate(mall)} className="card-rate compact" />
                    )}
                    {mall.situationNotes?.[0] && (
                      <p className="situation-note">{mall.situationNotes[0].label} · {minutesAgoLabel(mall.situationNotes[0])}. Community note, not crowding risk.</p>
                    )}
                    <ul className="why-list">{(mall.reasons || []).slice(0, 2).map(reason => <li key={reason}>{reason}</li>)}</ul>
                    <div className="card-inline-actions">
                      <button type="button" className="view-button" onClick={() => openMall(mall.id)}>View Details {icon('arrow', 16)}</button>
                      <button type="button" className="text-link" onClick={() => toggleCompare(mall)}>
                        {compareIds.includes(mall.id) ? 'Remove from compare' : 'Compare'}
                      </button>
                      <button type="button" className="text-link" onClick={() => toggleSaved(mall.id)}>
                        {savedIds.includes(mall.id) ? 'Saved' : 'Save to Favourites'}
                      </button>
                    </div>
                  </article>
                )}
              />
            </div>
          </section>
        )}
        {popularMalls.length > 0 && (
          <section className="for-you-section" id="popular-parking">
            <div className="section-heading">
              <div>
                <p className="overline">COMMUNITY ACTIVITY</p>
                <h2>Popular Parking</h2>
              </div>
              <p>Car parks receiving aggregated activity from multiple drivers.</p>
            </div>
            <p className="cold-start">
              {popularIsDemo
                ? 'Demo mode: includes synthetic demonstration activity, not only real drivers.'
                : 'Aggregate signed-in activity over 30 days — separate from your personal favourites.'}
            </p>
            <div className="for-you-grid">
              <SeeMoreList
                items={popularMalls}
                previewCount={3}
                expanded={showMorePopular}
                onToggle={() => setShowMorePopular(open => !open)}
                renderItem={(mall) => (
                  <article className="alt-card" key={mall.id}>
                    <h3>{mall.name}</h3>
                    <p className="alt-card-location">{icon('pin', 14)} {mall.city}</p>
                    <EstimatedCrowdingBlock compact demand={mall.demand} />
                    {(mall.structuredRate?.summary || parkingRate(mall)) && (
                      <RateBlock rate={mall.structuredRate?.summary || parkingRate(mall)} className="card-rate compact" />
                    )}
                    <div className="card-inline-actions">
                      <button type="button" className="view-button" onClick={() => openMall(mall.id)}>View Details {icon('arrow', 16)}</button>
                      <button type="button" className="text-link" onClick={() => toggleCompare(mall)}>
                        {compareIds.includes(mall.id) ? 'Remove from compare' : 'Compare'}
                      </button>
                      <button type="button" className="text-link" onClick={() => toggleSaved(mall.id)}>
                        {savedIds.includes(mall.id) ? 'Saved' : 'Save to Favourites'}
                      </button>
                    </div>
                  </article>
                )}
              />
            </div>
          </section>
        )}
        <section className="for-you-section" id="your-favourites">
          <div className="section-heading">
            <div>
              <p className="overline">SAVED BY YOU</p>
              <h2>Your Favourites</h2>
            </div>
            <p>Quick access to the car parks you have saved.</p>
          </div>
          {!savedMalls.length ? (
            <div className="empty-state">You haven&apos;t saved any car parks yet. Explore nearby parking and add your preferred locations.</div>
          ) : (
            <div className="for-you-grid">
              <SeeMoreList
                items={savedMalls}
                previewCount={3}
                expanded={showMoreFavourites}
                onToggle={() => setShowMoreFavourites(open => !open)}
                renderItem={(mall) => (
                  <article className="alt-card" key={mall.id}>
                    <h3>{mall.name}</h3>
                    <p className="alt-card-location">{icon('pin', 14)} {mall.address || mall.city}</p>
                    <EstimatedCrowdingBlock compact demand={mall.demand} />
                    {(mall.structuredRate?.summary || parkingRate(mall)) && (
                      <RateBlock rate={mall.structuredRate?.summary || parkingRate(mall)} className="card-rate compact" />
                    )}
                    <div className="card-inline-actions">
                      <button type="button" className="view-button" onClick={() => openMall(mall.id)}>View Details {icon('arrow', 16)}</button>
                      <button type="button" className="text-link" onClick={() => toggleSaved(mall.id)}>
                        Remove from Favourites
                      </button>
                    </div>
                  </article>
                )}
              />
            </div>
          )}
        </section>
        {previewAlerts.length > 0 && (
          <section className="home-alerts" id="parking-updates">
            <div className="section-heading collapsible-heading">
              <div>
                <p className="overline">UPDATES &amp; EVENTS</p>
                <h2>Parking Updates &amp; Events</h2>
              </div>
              <div className="section-heading-actions">
                <button type="button" className="text-link" onClick={() => goTo('notifications')}>View all</button>
                <button
                  type="button"
                  className="section-collapse-toggle"
                  aria-expanded={showUpdates}
                  onClick={() => setShowUpdates(open => !open)}
                >
                  {showUpdates ? 'Hide' : `Show (${Math.min(3, previewAlerts.length)})`}
                </button>
              </div>
            </div>
            {showUpdates && (
              <div className="alert-list compact">
                {previewAlerts.slice(0, 3).map(item => {
                  const formatted = formatAlertUpdate(item, malls);
                  return (
                    <button type="button" className={`alert-row update-card ${isUnread(item) ? 'unread' : ''}`} key={item.id} onClick={() => openNotification(item)}>
                      <span className="alert-dot" aria-hidden="true"/>
                      <span className="update-card-body">
                        <span className="update-card-top">
                          <b>{formatted.title}</b>
                          <small>{formatted.dateLabel}</small>
                        </span>
                        {formatted.carPark && <em className="update-car-park">{formatted.carPark}</em>}
                        <span className="update-summary">{formatted.summary}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
        <section className="explore-section" id="explore">
          <div className="section-heading collapsible-heading">
            <div>
              <p className="overline">DIRECTORY</p>
              <h2 id="mall-results">Explore Klang Valley Car Parks</h2>
            </div>
            <div className="section-heading-actions">
              <p>{loading ? 'Updating crowding-risk estimates…' : searchingNow
                ? `${filteredMalls.length} car park${filteredMalls.length === 1 ? '' : 's'} found`
                : `Showing ${exploreMalls.length} of ${malls.length}`}</p>
              <button
                type="button"
                className="section-collapse-toggle"
                aria-expanded={showExplore}
                onClick={() => setShowExplore(open => !open)}
              >
                {showExplore ? 'Collapse' : 'Expand'}
              </button>
            </div>
          </div>
          {showExplore && (
            <>
              <div className="mall-grid">{exploreMalls.map(mall => <MallCard key={mall.id} mall={mall} saved={savedIds.includes(mall.id)} usual={mall.id === pinnedUsualId} compared={compareIds.includes(mall.id)} onToggleSaved={toggleSaved} onOpen={openMall} onCompare={toggleCompare} />)}</div>
              {!loading && mallsError && <div className="empty-state" role="alert">{mallsError}</div>}
              {!loading && !mallsError && !filteredMalls.length && <div className="empty-state">No car parks match “{query}”. Try KLCC, Pavilion, Mid Valley, or Pyramid.</div>}
              {!loading && !searchingNow && malls.length > EXPLORE_PREVIEW && (
                <div className="explore-more">
                  <p>The rest of the directory stays behind search so this page stays easy to scan.</p>
                  <button type="button" className="explore-more-button" onClick={() => setShowAllMalls(open => !open)}>
                    {showAllMalls ? 'Show fewer car parks' : `Show all ${malls.length} car parks`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        <section className="how-section collapsible-how" id="how-it-works">
          <div className="section-heading collapsible-heading">
            <div>
              <p className="overline">HOW IT WORKS</p>
              <h2>How Parkwise Estimates Crowding Risk</h2>
            </div>
            <button
              type="button"
              className="section-collapse-toggle"
              aria-expanded={showHowItWorks}
              onClick={() => setShowHowItWorks(open => !open)}
            >
              {showHowItWorks ? 'Hide' : 'Show'}
            </button>
          </div>
          {showHowItWorks && (
            <div className="steps">
              <div className="step-card"><b>01</b><h3>We observe unique interest</h3><p>Searches, views, and navigation from the last hour are counted once per person and decay as they get older.</p></div>
              <div className="step-card"><b>02</b><h3>Trips can raise or lower risk</h3><p>People heading there now add crowding risk. Cancelling, or arriving more than two hours ago, lets the score fall again.</p></div>
              <div className="step-card"><b>03</b><h3>You get a leave-home decision</h3><p>Go now, wait, or try another nearby car park. This is Estimated Crowding Risk, not a promise of an empty bay.</p></div>
            </div>
          )}
        </section>
      </div>}
      {view === 'saved' && (
        <section className="account-page page-view" key="saved">
          {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
          <div className="section-heading"><div><p className="overline">SAVED MALLS</p><h2>Places you want to revisit.</h2></div><p>{savedMalls.length} saved</p></div>
          <div className="mall-grid">{savedMalls.map(mall => <MallCard key={mall.id} mall={mall} saved usual={mall.id === pinnedUsualId} compared={compareIds.includes(mall.id)} onToggleSaved={toggleSaved} onOpen={openMall} onCompare={toggleCompare} />)}</div>
          {!savedMalls.length && <div className="empty-state">No saved car parks yet. Tap the bookmark on a card to keep it here.</div>}
        </section>
      )}
      {view === 'trips' && (
        <div className="page-view" key="trips">
          {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
          <TripHistoryPage token={token} onOpen={openMall} />
        </div>
      )}
      {view === 'notifications' && (
        <div className="page-view" key="notifications">
          {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
          <NotificationsPage notifications={notifications} onOpen={openNotification} onMarkAll={markAllRead} />
        </div>
      )}
      {view === 'profile' && (
        <div className="page-view" key="profile">
          {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
          <ProfilePage user={user} token={token} malls={malls} onUpdated={persistSession} onNotice={setNotice} onSignedOutEverywhere={() => { signOut(); setNotice('You have been signed out of Parkwise on all devices.'); }} />
        </div>
      )}
    </main>
    <footer><a className="brand" href="#home" onClick={() => goTo('home')}><span>{icon('car', 20)}</span>Parkwise</a><p>Smart parking decision support for better mall visits.</p><span>© 2026 Parkwise</span></footer>
    {pageLoading && <PageLoader destination={pendingView} />}
    {selected && (
      <ModalFrame labelledBy="mall-dialog-title" onClose={() => { setSelected(null); setShowMoreDetails(false); setShowAlternatives(false); setTripFeedback(null); }}>
        <div className="detail-panel">
          <button className="dialog-close" onClick={() => { setSelected(null); setShowMoreDetails(false); setShowAlternatives(false); setTripFeedback(null); }} aria-label="Close details">{icon('close', 20)}</button>
          <span className={demandClass(selected.demand.level)}><i/> {selected.demand.label}</span>
          {selected.id === pinnedUsualId && <em className="usual-inline">Your usual car park</em>}
          {selected.highRiskFavourite && <em className="usual-inline">Favourite · high crowding risk</em>}
          <h2 id="mall-dialog-title">{selected.name}</h2>
          <p className="detail-address">{icon('pin', 17)} {selected.address}, {selected.city}{selected.opening_hours ? ` · ${selected.opening_hours}` : ''}</p>
          {parkingRate(selected) && <RateBlock rate={parkingRate(selected)} className="detail-rate" />}
          <RateProvenance rate={selected.structuredRate} />
          {selected.todayEvent && (
            <div className="event-banner">
              <p>{icon('spark', 16)} <b>{selected.todayEvent}</b> — possible tighter parking (estimate).</p>
              {selected.todayEventDetail?.description && <p>{selected.todayEventDetail.description}</p>}
            </div>
          )}
          <LeaveDecisionCard
            demand={selected.demand}
            recommendation={selected.recommendation || demandCopy[selected.demand.level]}
            alternative={selected.alternatives?.[0] || null}
            onOpenAlternative={openMall}
          />
          <div className="crowding-prominent">
            <EstimatedCrowdingBlock demand={selected.demand} />
            {selected.demand.isDemo && <p className="demo-label">Demonstration data: includes synthetic sample activity, not actual driver activity.</p>}
            <p className="rate-footnote">Behaviour-derived estimate based on recent recorded parking-related activity — not a vacant bay count. Actual occupancy data is unavailable. Google road traffic is separate.</p>
            <button
              type="button"
              className="secondary-action"
              onClick={() => setShowAlternatives(open => !open)}
              aria-expanded={showAlternatives}
            >
              Nearby Alternatives
            </button>
          </div>
          {showAlternatives && (
            <AlternativeList
              alternatives={selected.alternatives || []}
              compareIds={compareIds}
              onOpen={openMall}
              onCompare={toggleCompare}
            />
          )}
          <VisitingTimeBlock visitingTime={selected.visitingTime} />
          <div className="lot-map">
            <GoogleTrafficMap latitude={Number(selected.latitude) || 3.139} longitude={Number(selected.longitude) || 101.6869} zoom={16} showMarker={Number.isFinite(Number(selected.latitude)) && Number.isFinite(Number(selected.longitude))} title={`Map of ${selected.name}`} />
            <div className="lot-map-actions">
              <button type="button" className="secondary-action" onClick={() => openMaps(mapsPlaceUrl(selected))}>Open in Google Maps</button>
              <button type="button" className="navigate-button" onClick={() => openMaps(mapsDirectionsUrl(selected))}>Navigate there {icon('arrow', 18)}</button>
            </div>
          </div>
          <div className="detail-actions">
            <button type="button" className={`save-button dialog-save ${savedIds.includes(selected.id) ? 'saved' : ''}`} onClick={() => toggleSaved(selected.id)}>
              {icon('bookmark', 18)} {savedIds.includes(selected.id) ? 'Saved favourite' : 'Save as favourite'}
            </button>
            <button type="button" className="dialog-save" onClick={() => toggleCompare(selected)}>
              {icon('compare', 18)} {compareIds.includes(selected.id) ? 'Remove from compare' : 'Compare'}
            </button>
            {(!activeTrip || Number(activeTrip.mallId) !== selected.id) && (
              <button className="navigate-button" onClick={() => planTrip(selected.id)}>Plan this trip {icon('arrow', 18)}</button>
            )}
            {activeTrip && Number(activeTrip.mallId) === selected.id && activeTrip.status === 'PLANNING' && (
              <>
                <p className="trip-status-note">{icon('check', 16)} Planned for this trip</p>
                <button className="navigate-button" onClick={() => navigateTrip(activeTrip)}>Start navigation {icon('arrow', 18)}</button>
                <button type="button" className="dialog-save" onClick={() => cancelTrip(activeTrip)}>Cancel trip</button>
              </>
            )}
            {activeTrip && Number(activeTrip.mallId) === selected.id && activeTrip.status === 'NAVIGATING' && (
              <>
                <p className="trip-status-note">{icon('check', 16)} Navigation started</p>
                <button className="navigate-button" onClick={() => arriveTrip(activeTrip)}>I've arrived {icon('check', 18)}</button>
                <button type="button" className="dialog-save" onClick={() => cancelTrip(activeTrip)}>Cancel trip</button>
              </>
            )}
            {activeTrip && Number(activeTrip.mallId) === selected.id && activeTrip.status === 'ARRIVED' && (
              <p className="trip-status-note">{icon('check', 16)} Arrival confirmed{activeTrip.arrivedAt ? ` at ${formatTime(activeTrip.arrivedAt)}` : ''}.</p>
            )}
          </div>
          {tripFeedback && Number(tripFeedback.mallId) === Number(selected.id) && (
            <TripFeedbackCard
              stage={tripFeedback.stage}
              onHelpful={() => {
                setTripFeedback(null);
                setNotice(tripFeedback.stage === 'arrived'
                  ? 'Thanks — marked as helpful for your feedback notes.'
                  : 'Thanks — glad the leave-home advice helped.');
              }}
              onNotHelpful={() => {
                setTripFeedback(null);
                setNotice(tripFeedback.stage === 'arrived'
                  ? 'Thanks — leave a short situation note below so other drivers get a clearer picture.'
                  : 'Thanks — try another nearby lot from the decision card, or leave a situation note below.');
                window.setTimeout(() => {
                  document.querySelector<HTMLElement>('.detail-situation-block')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }, 50);
              }}
            />
          )}
          <div className="detail-situation-block">
            {selected.situationNotes?.length ? (
              <div className="situation-list">
                <h3>Drivers nearby</h3>
                {selected.situationNotes.slice(0, 3).map(note => (
                  <p className="situation-note" key={note.id}>{note.label} · {minutesAgoLabel(note)}</p>
                ))}
                <p className="rate-footnote">Community notes only. They do not change crowding risk.</p>
              </div>
            ) : null}
            <SituationReportForm
              mallId={selected.id}
              token={token}
              onReported={(note, message) => {
                setSelected(current => current ? { ...current, situationNotes: [note, ...(current.situationNotes || []).filter(item => item.id !== note.id)].slice(0, 3) } : current);
                setMalls(list => list.map(mall => mall.id === selected.id ? { ...mall, situationNotes: [note, ...(mall.situationNotes || [])].slice(0, 3) } : mall));
                setNotice(message);
              }}
            />
          </div>
          <button type="button" className="text-link detail-more-toggle" onClick={() => setShowMoreDetails(open => !open)}>
            {showMoreDetails ? 'Hide extra details' : 'Show score breakdown and forecast'}
          </button>
          {showMoreDetails && (
            <div className="detail-more">
              {selected.description && <p className="mall-description">{selected.description}</p>}
              <HorizonTabs horizon={forecastHorizon} onChange={setForecastHorizon} hasTrip={Boolean(activeTrip && Number(activeTrip.mallId) === selected.id)} />
              {selected.forecasts?.[forecastHorizon] && (
                <div className="forecast-card">
                  <div>
                    <small>{forecastHorizon === 0 ? 'Typical for this hour' : `Forecast in ${forecastHorizon} hour${forecastHorizon === 1 ? '' : 's'}`}</small>
                    {hasScore(selected.forecasts[forecastHorizon].score)
                      ? <strong>{selected.forecasts[forecastHorizon].score}<small>/100</small></strong>
                      : <strong className="no-estimate">No estimate</strong>}
                    <DemandMeter score={selected.forecasts[forecastHorizon].score} level={selected.forecasts[forecastHorizon].level} />
                  </div>
                  <p>{selected.forecasts[forecastHorizon].label}. {confidenceLabel(selected.forecasts[forecastHorizon].confidence)}.</p>
                </div>
              )}
              <DemandBreakdown demand={selected.demand} />
              {selected.parking?.map(parking => (
                <div className="parking-row" key={parking.id}>
                  <span>{icon('car', 20)}</span>
                  <div>
                    <b>{parking.name}</b>
                    {parking.layout_description && <p className="parking-layout">{parking.layout_description}</p>}
                    {parking.rate_description && <RateBlock rate={parking.rate_description} className="parking-rate" />}
                    {parking.total_bays != null && <p>{parking.total_bays.toLocaleString()} bays</p>}
                  </div>
                </div>
              ))}
              <p className="rate-footnote">Rates follow official operator pages and may change on site.</p>
            </div>
          )}
        </div>
      </ModalFrame>
    )}
    {tripConflict && (
      <ModalFrame labelledBy="trip-conflict-title" onClose={() => setTripConflict(null)}>
        <div className="detail-panel auth-panel">
          <button className="dialog-close" onClick={() => setTripConflict(null)} aria-label="Close">{icon('close', 20)}</button>
          <p className="overline">ACTIVE TRIP</p>
          <h2 id="trip-conflict-title">You already have an active trip</h2>
          <p className="auth-lead">You are currently planning {tripConflict.existing?.mallName}. Only one active trip is kept so the records stay clear.</p>
          <div className="detail-actions">
            <button type="button" className="navigate-button" onClick={() => { const mallId = tripConflict.existing.mallId; setTripConflict(null); openMall(mallId); }}>Continue with {tripConflict.existing.mallName}</button>
            <button type="button" className="dialog-save" onClick={() => planTrip(tripConflict.mallId, true)}>Cancel and plan this mall instead</button>
          </div>
        </div>
      </ModalFrame>
    )}
    {authMode && <AuthDialog mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} onSuccess={handleAuthSuccess} initialResetToken={linkedResetToken} />}
    <CompareTray
      ids={compareIds}
      names={compareNames}
      hidden={compareOpen}
      onOpen={() => openCompare()}
      onClear={() => setCompareIds([])}
      onRemove={(id) => setCompareIds((current) => current.filter((item) => item !== id))}
    />
    {compareOpen && (
      <CompareModal
        items={compareItems}
        loading={compareLoading}
        error={compareError}
        durationMinutes={compareDuration}
        userPreferences={user}
        onDurationChange={(minutes) => {
          setCompareDuration(minutes);
          openCompare(minutes);
        }}
        onRemove={(id) => {
          setCompareIds((current) => current.filter((item) => item !== id));
          setCompareItems((current) => current.filter((item) => item.id !== id));
        }}
        onClose={() => {
          setCompareOpen(false);
          window.setTimeout(() => document.querySelector<HTMLButtonElement>('.compare-tray-actions button.secondary-action')?.focus(), 0);
        }}
      />
    )}
    {preferencesOpen && (
      <PreferencesModal
        user={user}
        token={token}
        malls={malls}
        onUpdated={persistSession}
        onNotice={setNotice}
        onClose={() => setPreferencesOpen(false)}
      />
    )}
    {guideOpen && (
      <UserGuideModal
        onClose={() => {
          setGuideOpen(false);
          window.setTimeout(() => guideTriggerRef.current?.focus(), 0);
        }}
      />
    )}
  </div>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');
createRoot(root).render(<App />);
