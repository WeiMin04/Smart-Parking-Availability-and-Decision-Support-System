import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
const SESSION_KEY = 'parkwise-session';
const captureScreen = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('parkwiseCapture');

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
}

function saveSession(session) {
  if (!session?.token) localStorage.removeItem(SESSION_KEY);
  else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'U';
}

async function apiFetch(path, options = {}, token) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${API}${path}`, { ...options, headers });
}

async function readJson(response) {
  if (response.status === 204) return {};
  return response.json().catch(() => ({}));
}

const VIEW_LOADING_COPY = {
  home: 'Finding a better time to park…',
  saved: 'Opening your saved malls…',
  notifications: 'Checking parking-risk alerts…',
  profile: 'Opening your settings…',
  analytics: 'Loading demand analytics…'
};

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function PageLoader({ destination }) {
  return (
    <div className="page-loader" role="status" aria-live="polite" aria-busy="true">
      <div className="page-loader-orb" aria-hidden="true">
        <span className="page-loader-ring" />
        <span className="page-loader-mark">P</span>
      </div>
      <p className="page-loader-brand">Parkwise</p>
      <small>{VIEW_LOADING_COPY[destination] || 'Loading the next page…'}</small>
      <div className="page-loader-bar" aria-hidden="true"><i /></div>
    </div>
  );
}

const FEATURED_MALL_NAMES = ['Mid Valley Megamall', 'Pavilion Kuala Lumpur', 'Suria KLCC', 'Sunway Pyramid', '1 Utama Shopping Centre', 'IOI City Mall'];
const EXPLORE_PREVIEW = 6;
const sampleMalls = [
  { id: 1, name: 'Mid Valley Megamall', city: 'Kuala Lumpur', address: 'Lingkaran Syed Putra', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 28, level: 'moderate', label: 'Moderate demand', forecast: { score: 46, level: 'moderate', label: 'Moderate demand', horizonHours: 2 } } },
  { id: 2, name: 'Sunway Pyramid', city: 'Petaling Jaya', address: '3 Jalan PJS 11/15', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 16, level: 'low', label: 'Low demand', forecast: { score: 22, level: 'low', label: 'Low demand', horizonHours: 2 } } },
  { id: 3, name: '1 Utama Shopping Centre', city: 'Petaling Jaya', address: '1 Lebuh Bandar Utama', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 65, level: 'high', label: 'High demand', forecast: { score: 78, level: 'high', label: 'High demand', horizonHours: 2 } } },
  { id: 4, name: 'Pavilion Kuala Lumpur', city: 'Kuala Lumpur', address: '168 Jalan Bukit Bintang', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 42, level: 'moderate', label: 'Moderate demand', forecast: { score: 61, level: 'high', label: 'High demand', horizonHours: 2 } } },
  { id: 5, name: 'Suria KLCC', city: 'Kuala Lumpur', address: 'Kuala Lumpur City Centre', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 54, level: 'high', label: 'High demand', forecast: { score: 70, level: 'high', label: 'High demand', horizonHours: 2 } } },
  { id: 6, name: 'IOI City Mall', city: 'Putrajaya', address: 'Lebuh IRC, IOI Resort City', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 12, level: 'low', label: 'Low demand', forecast: { score: 18, level: 'low', label: 'Low demand', horizonHours: 2 } } }
];

const icon = (name, size = 20) => {
  const paths = {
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
    check: <><path d="M5 12.5 9.5 17 19 7"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
};
const isUnread = (item) => item.isRead !== true && item.isRead !== 1 && item.isRead !== '1';
const demandCopy = { low: 'A quieter time to arrive.', moderate: 'Plan for a little extra time.', high: 'Consider arriving earlier.', very_high: 'Try another time or mall.' };
const demandClass = (level) => `demand-chip ${level?.replace('_', '-') || 'low'}`;
const confidenceLabel = (value) => value === 'high' ? 'High confidence' : value === 'medium' ? 'Medium confidence' : 'Low confidence';
const mallTone = (mall) => `tone-${(Number(mall.id) % 4) + 1}`;

function DemandMeter({ score = 0, level }) {
  const safe = Math.max(0, Math.min(100, Number(score) || 0));
  return (
    <div className="demand-meter" title={`Interest score ${safe} of 100`} aria-hidden="true">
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
        <div className="map-label"><b>On your way</b><small>Check demand before departure</small></div>
      </div>
    </div>
  );
}

function MallCard({ mall, saved, onToggleSaved, onOpen }) {
  return (
    <article className="mall-card" style={{ '--stagger': `${(Number(mall.id) % 9) * 55}ms` }}>
      <div className="card-top">
        <span className={demandClass(mall.demand.level)}><i/> {mall.demand.label}</span>
        <button className={`save-button ${saved ? 'saved' : ''}`} onClick={event => { event.stopPropagation(); onToggleSaved(mall.id); }} aria-label={saved ? `Remove ${mall.name} from saved malls` : `Save ${mall.name}`}>{icon('bookmark', 19)}</button>
      </div>
      <div className={`mall-visual ${mallTone(mall)}`}>
        <div className="building building-a"/>
        <div className="building building-b"/>
        <div className="parking-sign">P</div>
        <span>{mall.city}</span>
        {mall.todayEvent && <em className="event-flag">Event today</em>}
      </div>
      <div className="card-content">
        <h3>{mall.name}</h3>
        <p className="location">{icon('pin', 16)} {mall.address}</p>
        <DemandMeter score={mall.demand.score} level={mall.demand.level} />
        <div className="demand-detail">
          <div><small>Interest now</small><b>{mall.demand.score}<small>/100</small></b></div>
          <p>{demandCopy[mall.demand.level] || demandCopy.low}</p>
        </div>
        {mall.demand.forecast && mall.demand.forecast.level !== mall.demand.level && (
          <p className="forecast-hint">Usually {mall.demand.forecast.label.toLowerCase()} in about {mall.demand.forecast.horizonHours || 2} hours.</p>
        )}
        <button className="view-button" onClick={() => onOpen(mall.id)}>View parking info {icon('arrow', 17)}</button>
      </div>
    </article>
  );
}

function AuthDialog({ mode, onModeChange, onClose, onSuccess }) {
  const isRegister = mode === 'register';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => { setError(''); }, [mode]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (isRegister && !name.trim()) return setError('Enter your name.');
    if (!email.trim()) return setError('Enter your email.');
    if (password.length < 8) return setError('Use a password with at least 8 characters.');
    if (isRegister && password !== confirmPassword) return setError('Passwords do not match.');
    setSubmitting(true);
    try {
      const path = isRegister ? '/auth/register' : '/auth/login';
      const body = isRegister ? { name: name.trim(), email, password } : { email, password };
      const response = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Unable to continue. Please try again.');
      onSuccess({ token: data.token, user: { ...data.user, email: data.user?.email || email.trim() } });
    } catch (err) {
      setError(err.message === 'Failed to fetch' ? 'Cannot reach the server. Start the API and try again.' : err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <aside className="modal" role="dialog" aria-modal="true" aria-labelledby="auth-dialog-title">
      <div className="detail-panel auth-panel">
        <button className="dialog-close" onClick={onClose} aria-label="Close sign in">{icon('close', 20)}</button>
        <span className="auth-icon">{icon('user', 22)}</span>
        <p className="overline">{isRegister ? 'NEW DRIVER ACCOUNT' : 'WELCOME BACK'}</p>
        <h2 id="auth-dialog-title">{isRegister ? 'Create your account' : 'Sign in to Parkwise'}</h2>
        <p className="auth-lead">Signed-in activity is used to personalise recommendations and demand-change alerts.</p>
        <div className="auth-tabs" role="tablist">
          <button type="button" className={!isRegister ? 'active' : ''} onClick={() => onModeChange('login')}>Sign in</button>
          <button type="button" className={isRegister ? 'active' : ''} onClick={() => onModeChange('register')}>Create account</button>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {isRegister && <>
            <label htmlFor="auth-name">Name</label>
            <input id="auth-name" autoComplete="name" value={name} onChange={event => setName(event.target.value)} placeholder="Your name" />
          </>}
          <label htmlFor="auth-email">Email</label>
          <input id="auth-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" />
          <label htmlFor="auth-password">Password</label>
          <input id="auth-password" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" />
          {isRegister && <>
            <label htmlFor="auth-confirm">Confirm password</label>
            <input id="auth-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Re-enter your password" />
          </>}
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="navigate-button" type="submit" disabled={submitting}>{submitting ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'} {icon('arrow', 18)}</button>
        </form>
      </div>
    </aside>
  );
}

function ProfilePage({ user, token, onUpdated, onNotice }) {
  const [name, setName] = useState(user.name || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => { setName(user.name || ''); }, [user.name]);

  async function saveProfile(event) {
    event.preventDefault();
    setProfileError('');
    if (!name.trim()) return setProfileError('Enter your name.');
    setSavingProfile(true);
    try {
      const response = await apiFetch('/auth/profile', { method: 'PATCH', body: JSON.stringify({ name: name.trim() }) }, token);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Unable to update your profile.');
      onUpdated({ token: data.token, user: data.user });
      onNotice('Your profile was updated.');
    } catch (err) {
      setProfileError(err.message === 'Failed to fetch' ? 'Cannot reach the server.' : err.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setPasswordError('');
    if (newPassword.length < 8) return setPasswordError('Use a new password with at least 8 characters.');
    if (newPassword !== confirmPassword) return setPasswordError('New passwords do not match.');
    setSavingPassword(true);
    try {
      const response = await apiFetch('/auth/password', { method: 'PATCH', body: JSON.stringify({ currentPassword, newPassword }) }, token);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Unable to change your password.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotice('Your password was changed.');
    } catch (err) {
      setPasswordError(err.message === 'Failed to fetch' ? 'Cannot reach the server.' : err.message);
    } finally {
      setSavingPassword(false);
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
          <p className="settings-lead">Update the name shown on your account.</p>
          <label htmlFor="profile-name">Name</label>
          <input id="profile-name" value={name} onChange={event => setName(event.target.value)} autoComplete="name" />
          <label htmlFor="profile-email">Email</label>
          <input id="profile-email" value={user.email || ''} readOnly />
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
      </div>
    </section>
  );
}

function NotificationsPage({ notifications, onOpen, onMarkAll }) {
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
              <small>{new Date(item.createdAt).toLocaleString()}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function formatTime(iso) {
  if (!iso) return 'just now';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return 'just now';
  }
}

function DemandBreakdown({ demand }) {
  const counts = demand?.counts;
  if (!counts) return null;
  const rows = [
    ['Searches', counts.searches, 2],
    ['Views', counts.views, 3],
    ['Navigation', counts.navigationRequests, 7],
    ['Favourites', counts.favourites, 1]
  ];
  return (
    <div className="demand-breakdown">
      <p className="freshness">Estimated from the last 2 hours of application activity · {formatTime(demand.calculatedAt)} · {confidenceLabel(demand.confidence)}</p>
      <p className="breakdown-title">Why this demand score?</p>
      <ul>
        {rows.map(([label, value, weight]) => (
          <li key={label}>
            <span>{label}</span>
            <span className="breakdown-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Number(value) * 12)}%` }} /></span>
            <b>{value} × {weight}</b>
          </li>
        ))}
      </ul>
      <small>PDI = min(100, round of the weighted total). This is interest, not empty bays. Planning and arrival improve funnel quality but do not change the CP1 formula.</small>
    </div>
  );
}

function HorizonTabs({ horizon, onChange, hasTrip }) {
  const options = [[0, 'Now'], [1, 'In 1 hour'], [2, hasTrip ? 'My trip (~2h)' : 'In 2 hours']];
  return (
    <div className="horizon-tabs" role="tablist" aria-label="Forecast horizon">
      {options.map(([value, label]) => (
        <button type="button" key={value} className={horizon === value ? 'active' : ''} onClick={() => onChange(value)}>{label}</button>
      ))}
    </div>
  );
}

function AlternativeList({ alternatives = [], onOpen }) {
  if (!alternatives.length) return null;
  return (
    <div className="alt-list">
      <h3>Ranked alternatives</h3>
      {alternatives.map(mall => (
        <article className="alt-card" key={mall.id}>
          <div>
            <b>{mall.name}</b>
            <span className={demandClass(mall.demand.level)}><i/> {mall.demand.label} · {mall.demand.score}/100</span>
          </div>
          {mall.demand.forecast && (
            <p className="forecast-hint">Forecast in {mall.demand.forecast.horizonHours || 2}h: {mall.demand.forecast.label} · {mall.demand.forecast.score}/100</p>
          )}
          {mall.decisionScore != null && <p className="forecast-hint">Decision score {mall.decisionScore}/100</p>}
          <ul className="why-list">
            {(mall.reasons || []).map(reason => <li key={reason}>{reason}</li>)}
          </ul>
          <button type="button" className="text-link" onClick={() => onOpen(mall.id)}>View this mall {icon('arrow', 16)}</button>
        </article>
      ))}
    </div>
  );
}

function AnalyticsPage({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiFetch('/admin/analytics', {}, token).then(async (response) => {
      const payload = await readJson(response);
      if (!response.ok) throw new Error(payload.message || 'Unable to load analytics.');
      setData(payload);
    }).catch((err) => setError(err.message === 'Failed to fetch' ? 'Cannot reach the server.' : err.message));
  }, [token]);
  const malls = data?.malls || [];
  return (
    <section className="account-page">
      <div className="section-heading">
        <div>
          <p className="overline">ADMIN ANALYTICS</p>
          <h2>Demand, forecast, and trip funnel.</h2>
        </div>
      </div>
      <p className="settings-lead">{data?.disclaimer || 'Behaviour-based estimated demand, not live occupancy.'}</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!data && !error && <p className="cold-start">Loading operator analytics…</p>}
      {malls.length > 0 && (
        <div className="analytics-table-wrap">
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Mall</th>
                <th>Now</th>
                <th>Forecast 2h</th>
                <th>Search→Plan</th>
                <th>Plan→Arrive</th>
                <th>Confidence</th>
              </tr>
            </thead>
            <tbody>
              {malls.map(mall => (
                <tr key={mall.id}>
                  <td>{mall.name}</td>
                  <td>{mall.demand?.label} · {mall.demand?.score}</td>
                  <td>{mall.forecast?.label} · {mall.forecast?.score}</td>
                  <td>{mall.funnel?.searchToPlanRate ?? 0}%</td>
                  <td>{mall.funnel?.planToArrivalRate ?? 0}%</td>
                  <td>{confidenceLabel(mall.confidence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CurrentTripPanel({ trip, onView, onNavigate, onArrive, onCancel }) {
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
      <p className="cold-start">This is a user-confirmed trip record. It is not proof that a parking bay is occupied.</p>
      <div className="trip-actions">
        <button type="button" className="secondary-action" onClick={() => onView(trip.mallId)}>View mall</button>
        {trip.status === 'PLANNING' && <button type="button" className="navigate-button" onClick={() => onNavigate(trip)}>Start navigation {icon('arrow', 18)}</button>}
        {trip.status === 'NAVIGATING' && <button type="button" className="navigate-button" onClick={() => onArrive(trip)}>I've arrived {icon('check', 18)}</button>}
        {trip.status !== 'ARRIVED' && <button type="button" className="text-link" onClick={() => onCancel(trip)}>Cancel trip</button>}
      </div>
    </section>
  );
}

function App() {
  const [malls, setMalls] = useState(sampleMalls);
  const [query, setQuery] = useState('');
  const [showAllMalls, setShowAllMalls] = useState(false);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savedIds, setSavedIds] = useState([]);
  const [savedMalls, setSavedMalls] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState(loadSession);
  const [authMode, setAuthMode] = useState(
    captureScreen === 'login' ? 'login' : captureScreen === 'register' ? 'register' : null
  );
  const [menuOpen, setMenuOpen] = useState(captureScreen === 'profile-menu');
  const [alertsOpen, setAlertsOpen] = useState(captureScreen === 'notif-menu');
  const [view, setView] = useState(
    captureScreen === 'saved' ? 'saved'
      : captureScreen === 'alerts' ? 'notifications'
        : captureScreen === 'profile' ? 'profile'
          : captureScreen === 'analytics' ? 'analytics'
            : 'home'
  );
  const [forYou, setForYou] = useState({ personalised: false, recommendations: [] });
  const [searching, setSearching] = useState(false);
  const [activeTrip, setActiveTrip] = useState(null);
  const [tripConflict, setTripConflict] = useState(null);
  const [forecastHorizon, setForecastHorizon] = useState(2);
  const [pageLoading, setPageLoading] = useState(false);
  const [pendingView, setPendingView] = useState(null);
  const pageLoadTimer = useRef(null);
  const token = session.token;
  const user = session.user;

  useEffect(() => () => {
    if (pageLoadTimer.current) clearTimeout(pageLoadTimer.current);
  }, []);

  function persistSession(next) {
    saveSession(next);
    setSession(next);
    setMenuOpen(false);
  }

  function goTo(nextView) {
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
    setForYou({ personalised: false, recommendations: [] });
    setActiveTrip(null);
    setTripConflict(null);
    setNotice('');
    setView('home');
    setAlertsOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch('/malls', {}, token).then(r => r.ok ? r.json() : Promise.reject()).then(setMalls).catch(() => setNotice('Showing sample mall data while the API is unavailable.')).finally(() => setLoading(false));
    apiFetch('/saved', {}, token).then(r => r.ok ? r.json() : []).then(list => {
      const mallsList = Array.isArray(list) ? list : [];
      setSavedMalls(mallsList);
      setSavedIds(mallsList.map(mall => mall.id));
    }).catch(() => {});
    apiFetch('/malls/for-you', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      if (data?.recommendations) setForYou(data);
    }).catch(() => {});
    apiFetch('/trips/active', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      setActiveTrip(data?.trip || null);
    }).catch(() => {});
  }, [token, user]);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    async function loadNotifications() {
      try {
        const response = await apiFetch('/notifications', {}, token);
        if (!response.ok || cancelled) return;
        const list = await response.json();
        if (!cancelled) setNotifications(Array.isArray(list) ? list : []);
      } catch { /* keep the last known list if the API is briefly unavailable */ }
    }
    loadNotifications();
    const timer = setInterval(loadNotifications, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [token]);

  const filteredMalls = useMemo(() => malls.filter(mall => `${mall.name} ${mall.city}`.toLowerCase().includes(query.toLowerCase())), [malls, query]);
  const searchingNow = Boolean(query.trim());
  const exploreMalls = useMemo(() => {
    if (searchingNow || showAllMalls) return filteredMalls;
    const featured = FEATURED_MALL_NAMES.map(name => filteredMalls.find(mall => mall.name === name)).filter(Boolean);
    const rest = filteredMalls.filter(mall => !featured.some(item => item.id === mall.id));
    return [...featured, ...rest].slice(0, EXPLORE_PREVIEW);
  }, [filteredMalls, searchingNow, showAllMalls]);
  const unreadCount = notifications.filter(isUnread).length;
  const previewAlerts = notifications.slice(0, 5);
  const personalPick = forYou.recommendations[0];

  async function runSearch(term = query) {
    const value = String(term || '').trim();
    setQuery(value);
    document.querySelector('#mall-results')?.scrollIntoView({ behavior: 'smooth' });
    if (!value) {
      setShowAllMalls(false);
      setLoading(true);
      apiFetch('/malls', {}, token).then(r => r.ok ? r.json() : Promise.reject()).then(setMalls).catch(() => {}).finally(() => setLoading(false));
      return;
    }
    setSearching(true);
    try {
      const response = await apiFetch('/malls/search', { method: 'POST', body: JSON.stringify({ query: value }) }, token);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Search could not be completed.');
      setMalls(Array.isArray(data) ? data : []);
      setNotice(`Search recorded for “${value}”. Matching malls now contribute to estimated demand.`);
      apiFetch('/malls/for-you', {}, token).then(r => r.ok ? r.json() : null).then(next => { if (next?.recommendations) setForYou(next); }).catch(() => {});
    } catch (err) {
      setNotice(err.message === 'Failed to fetch' ? 'Cannot reach the server to record this search.' : err.message);
    } finally {
      setSearching(false);
    }
  }

  async function openMall(id) {
    const fallback = malls.find(mall => mall.id === id) || savedMalls.find(mall => mall.id === id);
    try {
      const response = await apiFetch(`/malls/${id}`, {}, token);
      if (!response.ok) throw new Error();
      setSelected(await response.json());
      apiFetch(`/malls/${id}/interactions`, { method: 'POST', body: JSON.stringify({ type: 'view' }) }, token)
        .then(async (result) => {
          const data = await readJson(result);
          if (data.demand) setSelected(current => current?.id === id ? { ...current, demand: data.demand, recommendation: demandCopy[data.demand.level] || current.recommendation } : current);
          if (data.notification) setNotifications(items => [data.notification, ...items.filter(item => item.id !== data.notification.id)]);
        })
        .catch(() => {});
    } catch {
      if (fallback) setSelected({ ...fallback, description: 'Parking information for this shopping destination.', recommendation: demandCopy[fallback.demand.level], parking: [{ id: 1, name: 'Main mall car park', total_bays: 3200, rate_description: 'Rates vary by visit duration', operating_hours: fallback.opening_hours }] });
    }
  }

  async function toggleSaved(id) {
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

  function applyTrip(trip, extraNotice) {
    setActiveTrip(trip?.status === 'CANCELLED' ? null : trip);
    if (extraNotice) setNotice(extraNotice);
    apiFetch('/malls/for-you', {}, token).then(r => r.ok ? r.json() : null).then(data => {
      if (data?.recommendations) setForYou(data);
    }).catch(() => {});
  }

  async function planTrip(mallId, replace = false) {
    try {
      const response = await apiFetch('/trips', { method: 'POST', body: JSON.stringify({ mallId, replace }) }, token);
      const data = await readJson(response);
      if (response.status === 409) {
        setTripConflict({ existing: data.trip, mallId });
        return;
      }
      if (!response.ok) throw new Error(data.message || 'Unable to plan this trip.');
      setTripConflict(null);
      applyTrip(data.trip, `Planned for this trip: ${data.trip.mallName}. This records trip intention, not a favourite.`);
    } catch (err) {
      setNotice(err.message === 'Failed to fetch' ? 'Cannot reach the server.' : err.message);
    }
  }

  useEffect(() => {
    if (!captureScreen || captureScreen === 'landing' || captureScreen === 'login' || !user) return undefined;
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      if (captureScreen === 'search') await runSearch('Pavilion');
      if (captureScreen === 'details') await openMall(1);
      if (captureScreen === 'trip') await planTrip(1, true);
      if (captureScreen === 'saved' && !savedIds.includes(1)) await toggleSaved(1);
      if (captureScreen === 'recommendations') {
        window.setTimeout(() => document.querySelector('#recommendations, .recommendation-strip')?.scrollIntoView({ behavior: 'instant', block: 'start' }), 400);
      }
    })();
    return () => { cancelled = true; };
  }, [user, captureScreen]);

  async function navigateTrip(trip = activeTrip) {
    if (!trip) return;
    try {
      const response = await apiFetch(`/trips/${trip.id}/navigate`, { method: 'POST' }, token);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Unable to start navigation.');
      applyTrip(data.trip, 'Navigation started. This is travel intention, not confirmed arrival.');
      if (data.notification) {
        setNotifications(items => [data.notification, ...items.filter(item => item.id !== data.notification.id)]);
        setAlertsOpen(true);
      }
      if (data.demand) setSelected(current => current?.id === trip.mallId ? { ...current, demand: data.demand } : current);
    } catch (err) {
      setNotice(err.message);
    }
  }

  async function arriveTrip(trip = activeTrip) {
    if (!trip) return;
    try {
      const response = await apiFetch(`/trips/${trip.id}/arrive`, { method: 'POST' }, token);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Unable to confirm arrival.');
      applyTrip(data.trip, 'Arrival confirmed by you. This does not mean a parking bay is occupied.');
    } catch (err) {
      setNotice(err.message);
    }
  }

  async function cancelTrip(trip = activeTrip) {
    if (!trip) return;
    try {
      const response = await apiFetch(`/trips/${trip.id}/cancel`, { method: 'POST' }, token);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.message || 'Unable to cancel this trip.');
      applyTrip(null, 'Trip cancelled. It will not be treated as a completed visit.');
    } catch (err) {
      setNotice(err.message);
    }
  }

  async function markRead(id) {
    setNotifications(items => items.map(item => item.id === id ? { ...item, isRead: true } : item));
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }, token).catch(() => {});
  }

  async function markAllRead() {
    setNotifications(items => items.map(item => ({ ...item, isRead: true })));
    await apiFetch('/notifications/read-all', { method: 'PATCH' }, token).catch(() => {});
  }

  async function openNotification(item) {
    await markRead(item.id);
    setAlertsOpen(false);
    if (item.mallId) await openMall(item.mallId);
  }

  function handleAuthSuccess(next) {
    persistSession(next);
    setAuthMode(null);
    setView('home');
    setNotice(next.user?.name ? `Signed in as ${next.user.name}.` : 'You are signed in.');
  }

  const bestChoice = personalPick || [...malls].sort((a, b) => a.demand.score - b.demand.score)[0];
  const shellNav = (
    <nav className="topbar" aria-label="Primary navigation">
      <a className="brand" href="#home" onClick={() => goTo('home')}><span>{icon('car', 22)}</span>Parkwise</a>
      <div className="nav-links">
        {user ? (
          <>
            <button type="button" className={view === 'home' ? 'active' : ''} onClick={() => goTo('home')}>Explore</button>
            <button type="button" className={view === 'saved' ? 'active' : ''} onClick={() => goTo('saved')}>Saved</button>
            <button type="button" className={view === 'notifications' ? 'active' : ''} onClick={() => goTo('notifications')}>Alerts</button>
            {user.role === 'admin' && <button type="button" className={view === 'analytics' ? 'active' : ''} onClick={() => goTo('analytics')}>Analytics</button>}
          </>
        ) : <a href="#how-it-works">How it works</a>}
      </div>
      {user ? (
        <div className="header-tools">
          <div className="account-menu">
            <button type="button" className={`bell-button ${unreadCount ? 'has-unread' : ''}`} aria-expanded={alertsOpen} aria-label="Notifications" onClick={() => { setAlertsOpen(open => !open); setMenuOpen(false); }}>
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
          <div className="account-menu">
            <button className="profile-button" aria-expanded={menuOpen} aria-label={`Account menu for ${user.name}`} onClick={() => { setMenuOpen(open => !open); setAlertsOpen(false); }}>{initials(user.name)}</button>
            {menuOpen && (
              <div className="account-dropdown">
                <p><b>{user.name}</b><small>{user.email || user.role}</small></p>
                <button type="button" onClick={() => goTo('profile')}>Profile and settings</button>
                <button type="button" onClick={() => goTo('saved')}>Saved malls</button>
                <button type="button" onClick={() => goTo('notifications')}>Alerts</button>
                {user.role === 'admin' && <button type="button" onClick={() => goTo('analytics')}>Demand analytics</button>}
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
        <section className="hero">
          <div className="hero-copy">
            <p className="overline">SMART PARKING DECISION SUPPORT</p>
            <h1>See demand first.<em> Then decide.</em></h1>
            <p className="hero-description">Parkwise helps drivers choose a better time to visit a mall. Sign in to search malls, view estimated parking demand, and get trip guidance.</p>
            <div className="hero-actions">
              <button type="button" className="primary-action" onClick={() => setAuthMode('login')}>Sign in {icon('arrow', 18)}</button>
              <button type="button" className="ghost-action" onClick={() => setAuthMode('register')}>Create a free account</button>
            </div>
            <p className="data-note">{icon('spark', 15)} Estimates use app activity, not live sensor occupancy.</p>
            <div className="hero-stats">
              <div><b>28</b><small>Klang Valley malls</small></div>
              <div><b>2 hours</b><small>Rolling PDI window</small></div>
              <div><b>0–100</b><small>Interest score, not empty bays</small></div>
            </div>
          </div>
          <HeroArt />
        </section>
        <section className="how-section landing-how" id="how-it-works">
          <div className="how-title"><p className="overline">HOW IT WORKS</p><h2>Useful guidance,<br/>without pretending to know everything.</h2></div>
          <div className="steps">
            <div className="step-card"><b>01</b><h3>We observe interest</h3><p>Searches, views, and navigation from the last two hours are counted as intent signals. Planning and arrival improve the trip funnel.</p></div>
            <div className="step-card"><b>02</b><h3>We estimate and forecast</h3><p>Those signals become a demand level now, plus a usual pattern for the next 1–2 hours.</p></div>
            <div className="step-card"><b>03</b><h3>You decide</h3><p>Ranked alternatives combine forecasted demand, your history, and trip intention. The final decision stays with you.</p></div>
          </div>
        </section>
      </main>
      <footer><a className="brand" href="#home"><span>{icon('car', 20)}</span>Parkwise</a><p>Sign in to view mall parking information and demand estimates.</p><span>© 2026 Parkwise</span></footer>
      {authMode && <AuthDialog mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} onSuccess={handleAuthSuccess} />}
    </div>;
  }

  return <div className="app-shell">
    {shellNav}
    <main id="home">
      {view === 'home' && <div className="page-view" key="home">
        <section className="hero">
          <div className="hero-copy">
            <p className="overline">PARKING, MADE LESS UNCERTAIN</p>
            <h1>Choose a better time <em>to park.</em></h1>
            <p className="hero-description">See estimated parking demand before you leave. We turn current app activity into simple, practical trip guidance.</p>
            <button type="button" className="primary-action" onClick={() => document.querySelector('#explore')?.scrollIntoView({ behavior: 'smooth' })}>Find a mall {icon('arrow', 18)}</button>
            <p className="data-note">{icon('spark', 15)} Estimates use recent app activity, not live sensor occupancy.</p>
          </div>
          <HeroArt />
        </section>
        <section className="planner" aria-label="Parking trip planner">
          <div className="planner-header"><span className="planner-icon">{icon('search', 20)}</span><div><b>Where are you heading?</b><small>Search records interest used in the demand estimate</small></div></div>
          <form className="search-box" onSubmit={event => { event.preventDefault(); runSearch(); }}>
            <label className="sr-only" htmlFor="mall-search">Search malls</label>
            {icon('search', 19)}
            <input id="mall-search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Try “Pavilion”, “KLCC”, or “Shah Alam”"/>
            <button type="submit" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
          </form>
          <div className="quick-links"><span>Popular:</span>{['Mid Valley', 'Pavilion', 'Suria KLCC', 'Sunway Pyramid', '1 Utama', 'IOI City Mall', 'Shah Alam'].map(place => <button type="button" key={place} onClick={() => runSearch(place)}>{place}</button>)}</div>
        </section>
        {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
        <CurrentTripPanel trip={activeTrip} onView={openMall} onNavigate={navigateTrip} onArrive={arriveTrip} onCancel={cancelTrip} />
        <section className="recommendation-strip">
          <div>
            <p className="overline">{forYou.personalised ? 'RECOMMENDED FOR YOU' : 'DEMAND-BASED SUGGESTION'}</p>
            <h2>{bestChoice ? `${bestChoice.name} is the better choice for this trip.` : 'Find a quieter parking option.'}</h2>
            <p>{forYou.personalised
              ? `${bestChoice?.name || 'This mall'} is ranked from forecasted demand, your recent activity, and trip intention${bestChoice?.decisionScore != null ? ` (decision score ${bestChoice.decisionScore}/100)` : ''}.`
              : 'Not enough personal history yet. This suggestion uses forecasted demand until you search, view, or save malls.'}</p>
          </div>
          {bestChoice && <button className="secondary-action" onClick={() => openMall(bestChoice.id)}>View suggestion {icon('arrow', 17)}</button>}
        </section>
        {forYou.recommendations.length > 0 && (
          <section className="for-you-section" id="recommendations">
            <div className="section-heading"><div><p className="overline">DECISION SUPPORT</p><h2>Why these malls?</h2></div></div>
            <div className="for-you-grid">
              {forYou.recommendations.map(mall => (
                <article className="alt-card" key={mall.id}>
                  <span className={demandClass(mall.demand.level)}><i/> {mall.demand.label}</span>
                  <h3>{mall.name}</h3>
                  <p>{mall.city} · now {mall.demand.score}/100{mall.demand.forecast ? ` · in 2h ${mall.demand.forecast.score}/100` : ''}</p>
                  <DemandMeter score={mall.demand.score} level={mall.demand.level} />
                  <ul className="why-list">{(mall.reasons || []).map(reason => <li key={reason}>{reason}</li>)}</ul>
                  <button type="button" className="view-button" onClick={() => openMall(mall.id)}>View parking info {icon('arrow', 17)}</button>
                </article>
              ))}
            </div>
          </section>
        )}
        {previewAlerts.length > 0 && (
          <section className="home-alerts">
            <div className="section-heading"><div><p className="overline">RECENT ALERTS</p><h2>Events that may make parking harder today.</h2></div><button type="button" className="text-link" onClick={() => goTo('notifications')}>View all</button></div>
            <div className="alert-list compact">
              {previewAlerts.slice(0, 3).map(item => (
                <button type="button" className={`alert-row ${isUnread(item) ? 'unread' : ''}`} key={item.id} onClick={() => openNotification(item)}>
                  <span className="alert-dot" aria-hidden="true"/>
                  <span><b>{item.message}</b><small>{item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}</small></span>
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="explore-section" id="explore">
          <div className="section-heading">
            <div>
              <p className="overline">EXPLORE MALLS</p>
              <h2 id="mall-results">Plan with a clearer picture.</h2>
            </div>
            <p>{loading ? 'Updating demand estimates…' : searchingNow
              ? `${filteredMalls.length} mall${filteredMalls.length === 1 ? '' : 's'} found`
              : `Showing ${exploreMalls.length} of ${malls.length}`}</p>
          </div>
          <div className="mall-grid">{exploreMalls.map(mall => <MallCard key={mall.id} mall={mall} saved={savedIds.includes(mall.id)} onToggleSaved={toggleSaved} onOpen={openMall} />)}</div>
          {!loading && !filteredMalls.length && <div className="empty-state">No malls match “{query}”. Try another search.</div>}
          {!loading && !searchingNow && malls.length > EXPLORE_PREVIEW && (
            <div className="explore-more">
              <p>The rest of the directory stays behind search so this page stays easy to scan.</p>
              <button type="button" className="explore-more-button" onClick={() => setShowAllMalls(open => !open)}>
                {showAllMalls ? 'Show fewer malls' : `Show all ${malls.length} malls`}
              </button>
            </div>
          )}
        </section>
        <section className="how-section" id="how-it-works">
          <div className="how-title"><p className="overline">HOW IT WORKS</p><h2>Useful guidance,<br/>without pretending to know everything.</h2></div>
          <div className="steps">
            <div className="step-card"><b>01</b><h3>We observe interest</h3><p>Searches, views, and navigation from the last two hours are counted as intent signals. Planning and arrival improve the trip funnel.</p></div>
            <div className="step-card"><b>02</b><h3>We estimate and forecast</h3><p>Those signals become a demand level now, plus a usual pattern for the next 1–2 hours.</p></div>
            <div className="step-card"><b>03</b><h3>You decide</h3><p>Ranked alternatives combine forecasted demand, your history, and trip intention. The final decision stays with you.</p></div>
          </div>
        </section>
      </div>}
      {view === 'saved' && (
        <section className="account-page page-view" key="saved">
          {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
          <div className="section-heading"><div><p className="overline">SAVED MALLS</p><h2>Places you want to revisit.</h2></div><p>{savedMalls.length} saved</p></div>
          <div className="mall-grid">{savedMalls.map(mall => <MallCard key={mall.id} mall={mall} saved onToggleSaved={toggleSaved} onOpen={openMall} />)}</div>
          {!savedMalls.length && <div className="empty-state">No saved malls yet. Tap the bookmark on a mall card to keep it here.</div>}
        </section>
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
          <ProfilePage user={user} token={token} onUpdated={persistSession} onNotice={setNotice} />
        </div>
      )}
      {view === 'analytics' && user.role === 'admin' && (
        <div className="page-view" key="analytics">
          {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
          <AnalyticsPage token={token} />
        </div>
      )}
    </main>
    <footer><a className="brand" href="#home" onClick={() => goTo('home')}><span>{icon('car', 20)}</span>Parkwise</a><p>Smart parking decision support for better mall visits.</p><span>© 2026 Parkwise</span></footer>
    {pageLoading && <PageLoader destination={pendingView} />}
    {selected && (
      <aside className="modal" role="dialog" aria-modal="true" aria-labelledby="mall-dialog-title">
        <div className="detail-panel">
          <button className="dialog-close" onClick={() => setSelected(null)} aria-label="Close details">{icon('close', 20)}</button>
          <span className={demandClass(selected.demand.level)}><i/> {selected.demand.label}</span>
          <h2 id="mall-dialog-title">{selected.name}</h2>
          <p className="detail-address">{icon('pin', 17)} {selected.address}, {selected.city}</p>
          {selected.opening_hours && <p className="detail-address">{icon('clock', 17)} {selected.opening_hours}</p>}
          {selected.description && <p className="mall-description">{selected.description}</p>}
          {selected.todayEvent && (
            <p className="event-banner">{icon('spark', 16)} {selected.name} has “{selected.todayEvent}” today. Parking may be harder to find than usual.</p>
          )}
          <div className="estimate-card">
            <div>
              <small>Estimated parking demand now</small>
              <strong>{selected.demand.score}<small>/100</small></strong>
              <DemandMeter score={selected.demand.score} level={selected.demand.level} />
            </div>
            <p>{selected.recommendationsByHorizon?.[forecastHorizon] || selected.recommendation || demandCopy[selected.demand.level]}</p>
          </div>
          <HorizonTabs horizon={forecastHorizon} onChange={setForecastHorizon} hasTrip={Boolean(activeTrip && Number(activeTrip.mallId) === selected.id)} />
          {selected.forecasts?.[forecastHorizon] && (
            <div className="forecast-card">
              <div>
                <small>{forecastHorizon === 0 ? 'Typical for this hour' : `Forecast in ${forecastHorizon} hour${forecastHorizon === 1 ? '' : 's'}`}</small>
                <strong>{selected.forecasts[forecastHorizon].score}<small>/100</small></strong>
                <DemandMeter score={selected.forecasts[forecastHorizon].score} level={selected.forecasts[forecastHorizon].level} />
              </div>
              <p>
                {selected.forecasts[forecastHorizon].label}. {confidenceLabel(selected.forecasts[forecastHorizon].confidence)}.
                {selected.forecasts[forecastHorizon].method === 'fallback_current' ? ' Not enough history yet, so this follows current demand.' : ' Blended from the same weekday/hour pattern and current PDI.'}
              </p>
            </div>
          )}
          <DemandBreakdown demand={selected.demand} />
          {!selected.personalised && <p className="cold-start">Personalised alternatives get stronger after you search, view, or save malls.</p>}
          <h3>Parking information</h3>
          {selected.parking?.map(parking => (
            <div className="parking-row" key={parking.id}>
              <span>{icon('car', 20)}</span>
              <div>
                <b>{parking.name}</b>
                <p>{parking.total_bays?.toLocaleString()} bays · {parking.rate_description}</p>
                <small>{icon('clock', 14)} {parking.operating_hours}</small>
              </div>
            </div>
          ))}
          <AlternativeList alternatives={selected.alternatives} onOpen={openMall} />
          <div className="detail-actions">
            <button type="button" className={`save-button dialog-save ${savedIds.includes(selected.id) ? 'saved' : ''}`} onClick={() => toggleSaved(selected.id)}>
              {icon('bookmark', 18)} {savedIds.includes(selected.id) ? 'Saved favourite' : 'Save as favourite'}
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
              <p className="trip-status-note">{icon('check', 16)} Arrival confirmed{activeTrip.arrivedAt ? ` at ${formatTime(activeTrip.arrivedAt)}` : ''}. This is user-confirmed, not bay occupancy.</p>
            )}
          </div>
        </div>
      </aside>
    )}
    {tripConflict && (
      <aside className="modal" role="dialog" aria-modal="true" aria-labelledby="trip-conflict-title">
        <div className="detail-panel auth-panel">
          <button className="dialog-close" onClick={() => setTripConflict(null)} aria-label="Close">{icon('close', 20)}</button>
          <p className="overline">ACTIVE TRIP</p>
          <h2 id="trip-conflict-title">You already have an active trip</h2>
          <p className="auth-lead">You are currently planning {tripConflict.existing?.mallName}. Only one active trip is kept so the records stay clear.</p>
          <div className="detail-actions">
            <button type="button" className="navigate-button" onClick={() => { const mallId = tripConflict.existing.mallId; setTripConflict(null); openMall(mallId); }}>Continue with {tripConflict.existing?.mallName}</button>
            <button type="button" className="dialog-save" onClick={() => planTrip(tripConflict.mallId, true)}>Cancel and plan this mall instead</button>
          </div>
        </div>
      </aside>
    )}
    {authMode && <AuthDialog mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} onSuccess={handleAuthSuccess} />}
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
