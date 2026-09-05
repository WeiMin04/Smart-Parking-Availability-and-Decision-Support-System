import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
const SESSION_KEY = 'parkwise-session';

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
const sampleMalls = [
  { id: 1, name: 'Mid Valley Megamall', city: 'Kuala Lumpur', address: 'Lingkaran Syed Putra', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 28, level: 'moderate', label: 'Moderate demand' } },
  { id: 2, name: 'Sunway Pyramid', city: 'Petaling Jaya', address: '3 Jalan PJS 11/15', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 16, level: 'low', label: 'Low demand' } },
  { id: 3, name: '1 Utama Shopping Centre', city: 'Petaling Jaya', address: '1 Lebuh Bandar Utama', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 65, level: 'high', label: 'High demand' } }
];

const icon = (name, size = 20) => {
  const paths = {
    search: <><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></>, pin: <><path d="M12 21s7-5.2 7-12a7 7 0 1 0-14 0c0 6.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></>, car: <><path d="M5 16 6.5 9h11L19 16"/><path d="M3 16h18v3H3zM6 19v2m12-2v2"/><circle cx="7.5" cy="15" r="1"/><circle cx="16.5" cy="15" r="1"/></>, arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>, clock: <><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></>, spark: <path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/>, bookmark: <path d="M7 4h10v17l-5-3-5 3V4Z"/>, close: <><path d="m7 7 10 10M17 7 7 17"/></>, user: <><circle cx="12" cy="8" r="3.2"/><path d="M5 19c1.4-3.2 3.9-5 7-5s5.6 1.8 7 5"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
};
const demandCopy = { low: 'A quieter time to arrive.', moderate: 'Plan for a little extra time.', high: 'Consider arriving earlier.', very_high: 'Try another time or mall.' };
const demandClass = (level) => `demand-chip ${level?.replace('_', '-') || 'low'}`;

function AuthDialog({ mode, onModeChange, onClose, onSuccess }) {
  const isRegister = mode === 'register';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => { setError(''); }, [mode]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (isRegister && !name.trim()) return setError('Enter your name.');
    if (!email.trim()) return setError('Enter your email.');
    if (password.length < 8) return setError('Use a password with at least 8 characters.');
    setSubmitting(true);
    try {
      const path = isRegister ? '/auth/register' : '/auth/login';
      const body = isRegister ? { name: name.trim(), email, password } : { email, password };
      const response = await apiFetch(path, { method: 'POST', body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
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
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="navigate-button" type="submit" disabled={submitting}>{submitting ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'} {icon('arrow', 18)}</button>
        </form>
      </div>
    </aside>
  );
}

function App() {
  const [malls, setMalls] = useState(sampleMalls);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState([]);
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState(loadSession);
  const [authMode, setAuthMode] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const token = session.token;
  const user = session.user;

  function persistSession(next) {
    saveSession(next);
    setSession(next);
    setMenuOpen(false);
  }

  function signOut() {
    persistSession({ token: null, user: null });
    setSelected(null);
    setSaved([]);
    setNotice('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch('/malls', {}, token).then(r => r.ok ? r.json() : Promise.reject()).then(setMalls).catch(() => setNotice('Showing sample mall data while the API is unavailable.')).finally(() => setLoading(false));
  }, [token, user]);
  const filteredMalls = useMemo(() => malls.filter(mall => `${mall.name} ${mall.city}`.toLowerCase().includes(query.toLowerCase())), [malls, query]);
  async function openMall(id) {
    const fallback = malls.find(mall => mall.id === id);
    try {
      const response = await apiFetch(`/malls/${id}`, {}, token);
      if (!response.ok) throw new Error();
      setSelected(await response.json());
      apiFetch(`/malls/${id}/interactions`, { method: 'POST', body: JSON.stringify({ type: 'view' }) }, token);
    } catch {
      setSelected({ ...fallback, description: 'Parking information for this shopping destination.', recommendation: demandCopy[fallback.demand.level], parking: [{ id: 1, name: 'Main mall car park', total_bays: 3200, rate_description: 'Rates vary by visit duration', operating_hours: fallback.opening_hours }] });
    }
  }
  function toggleSaved(id) { setSaved(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id]); }
  function requestNavigation(id) {
    apiFetch(`/malls/${id}/interactions`, { method: 'POST', body: JSON.stringify({ type: 'navigation' }) }, token).catch(() => {});
    setNotice('Navigation request saved. Open your preferred maps app to start directions.');
  }
  function handleAuthSuccess(next) {
    persistSession(next);
    setAuthMode(null);
    setNotice(next.user?.name ? `Signed in as ${next.user.name}.` : 'You are signed in.');
  }
  const bestChoice = [...malls].sort((a, b) => a.demand.score - b.demand.score)[0];
  const shellNav = (
    <nav className="topbar" aria-label="Primary navigation">
      <a className="brand" href="#home"><span>{icon('car', 22)}</span>Parkwise</a>
      <div className="nav-links">
        {user ? <a href="#explore">Explore</a> : <a href="#how-it-works">How it works</a>}
        {user && <a href="#how-it-works">How it works</a>}
      </div>
      {user ? (
        <div className="account-menu">
          <button className="profile-button" aria-expanded={menuOpen} aria-label={`Account menu for ${user.name}`} onClick={() => setMenuOpen(open => !open)}>{initials(user.name)}</button>
          {menuOpen && (
            <div className="account-dropdown">
              <p><b>{user.name}</b><small>{user.email || user.role}</small></p>
              <button type="button" onClick={signOut}>Sign out</button>
            </div>
          )}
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
      <main id="home">
        <section className="hero"><div className="hero-copy"><p className="overline">SMART PARKING DECISION SUPPORT</p><h1>See demand first.<em> Then decide.</em></h1><p className="hero-description">Parkwise helps drivers choose a better time to visit a mall. Sign in to search malls, view estimated parking demand, and get trip guidance.</p><div className="hero-actions"><button type="button" className="primary-action" onClick={() => setAuthMode('login')}>Sign in {icon('arrow', 18)}</button><button type="button" className="ghost-action" onClick={() => setAuthMode('register')}>Create a free account</button></div><p className="data-note">{icon('spark', 15)} Estimates use app activity, not live sensor occupancy.</p></div><div className="hero-art" aria-hidden="true"><div className="route route-one"/><div className="route route-two"/><div className="map-card"><span className="map-pin pin-one">{icon('pin', 18)}</span><span className="map-pin pin-two">{icon('pin', 18)}</span><div className="car-marker">{icon('car', 28)}</div><div className="map-label"><b>On your way</b><small>Check demand before departure</small></div></div></div></section>
        <section className="how-section landing-how" id="how-it-works"><div className="how-title"><p className="overline">HOW IT WORKS</p><h2>Useful guidance,<br/>without pretending to know everything.</h2></div><div className="steps"><div><b>01</b><h3>We observe interest</h3><p>Searches, parking views, and navigation requests are counted as intent signals.</p></div><div><b>02</b><h3>We estimate demand</h3><p>Recent signals are converted into an easy-to-read demand level.</p></div><div><b>03</b><h3>You decide</h3><p>Use the estimate to choose when and where to park. The final decision stays with you.</p></div></div></section>
      </main>
      <footer><a className="brand" href="#home"><span>{icon('car', 20)}</span>Parkwise</a><p>Sign in to view mall parking information and demand estimates.</p><span>© 2026 Parkwise</span></footer>
      {authMode && <AuthDialog mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} onSuccess={handleAuthSuccess} />}
    </div>;
  }

  return <div className="app-shell">
    {shellNav}
    <main id="home">
      <section className="hero"><div className="hero-copy"><p className="overline">PARKING, MADE LESS UNCERTAIN</p><h1>Choose a better time <em>to park.</em></h1><p className="hero-description">See estimated parking demand before you leave. We turn current app activity into simple, practical trip guidance.</p><a className="primary-action" href="#explore">Find a mall {icon('arrow', 18)}</a><p className="data-note">{icon('spark', 15)} Estimates use recent app activity, not live sensor occupancy.</p></div><div className="hero-art" aria-hidden="true"><div className="route route-one"/><div className="route route-two"/><div className="map-card"><span className="map-pin pin-one">{icon('pin', 18)}</span><span className="map-pin pin-two">{icon('pin', 18)}</span><div className="car-marker">{icon('car', 28)}</div><div className="map-label"><b>On your way</b><small>Check demand before departure</small></div></div></div></section>
      <section className="planner" aria-label="Parking trip planner"><div className="planner-header"><span className="planner-icon">{icon('search', 20)}</span><div><b>Where are you heading?</b><small>Search a shopping mall or city</small></div></div><div className="search-box"><label className="sr-only" htmlFor="mall-search">Search malls</label>{icon('search', 19)}<input id="mall-search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Try “Mid Valley” or “Petaling Jaya”"/><button onClick={() => document.querySelector('#mall-results')?.scrollIntoView({ behavior: 'smooth' })}>Search</button></div><div className="quick-links"><span>Popular:</span>{['Mid Valley', 'Sunway Pyramid', '1 Utama'].map(place => <button key={place} onClick={() => setQuery(place)}>{place}</button>)}</div></section>
      {notice && <div className="notice" role="status">{icon('spark', 16)} {notice}<button onClick={() => setNotice('')} aria-label="Dismiss notification">{icon('close', 15)}</button></div>}
      <section className="recommendation-strip"><div><p className="overline">SMART SUGGESTION</p><h2>{bestChoice ? `${bestChoice.name} looks like the easier choice.` : 'Find a quieter parking option.'}</h2><p>{bestChoice ? `Its current interest score is ${bestChoice.demand.score}/100, lower than other listed malls.` : 'Search to compare current demand.'}</p></div>{bestChoice && <button className="secondary-action" onClick={() => openMall(bestChoice.id)}>View suggestion {icon('arrow', 17)}</button>}</section>
      <section className="explore-section" id="explore"><div className="section-heading"><div><p className="overline">EXPLORE MALLS</p><h2 id="mall-results">Plan with a clearer picture.</h2></div><p>{loading ? 'Updating demand estimates…' : `${filteredMalls.length} mall${filteredMalls.length === 1 ? '' : 's'} found`}</p></div><div className="mall-grid">{filteredMalls.map(mall => <article className="mall-card" key={mall.id}><div className="card-top"><span className={demandClass(mall.demand.level)}><i/> {mall.demand.label}</span><button className={`save-button ${saved.includes(mall.id) ? 'saved' : ''}`} onClick={() => toggleSaved(mall.id)} aria-label={`Save ${mall.name}`}>{icon('bookmark', 19)}</button></div><div className="mall-visual"><div className="building building-a"/><div className="building building-b"/><div className="parking-sign">P</div><span>{mall.city}</span></div><div className="card-content"><h3>{mall.name}</h3><p className="location">{icon('pin', 16)} {mall.address}</p><div className="card-divider"/><div className="demand-detail"><div><small>Interest score</small><b>{mall.demand.score}<small>/100</small></b></div><p>{demandCopy[mall.demand.level] || demandCopy.low}</p></div><button className="view-button" onClick={() => openMall(mall.id)}>View parking info {icon('arrow', 17)}</button></div></article>)}</div>{!loading && !filteredMalls.length && <div className="empty-state">No malls match “{query}”. Try another search.</div>}</section>
      <section className="how-section" id="how-it-works"><div className="how-title"><p className="overline">HOW IT WORKS</p><h2>Useful guidance,<br/>without pretending to know everything.</h2></div><div className="steps"><div><b>01</b><h3>We observe interest</h3><p>Searches, parking views, and navigation requests are counted as intent signals.</p></div><div><b>02</b><h3>We estimate demand</h3><p>Recent signals are converted into an easy-to-read demand level.</p></div><div><b>03</b><h3>You decide</h3><p>Use the estimate to choose when and where to park. The final decision stays with you.</p></div></div></section>
    </main>
    <footer><a className="brand" href="#home"><span>{icon('car', 20)}</span>Parkwise</a><p>Smart parking decision support for better mall visits.</p><span>© 2026 Parkwise</span></footer>
    {selected && <aside className="modal" role="dialog" aria-modal="true" aria-labelledby="mall-dialog-title"><div className="detail-panel"><button className="dialog-close" onClick={() => setSelected(null)} aria-label="Close details">{icon('close', 20)}</button><span className={demandClass(selected.demand.level)}><i/> {selected.demand.label}</span><h2 id="mall-dialog-title">{selected.name}</h2><p className="detail-address">{icon('pin', 17)} {selected.address}, {selected.city}</p><div className="estimate-card"><div><small>Estimated demand right now</small><strong>{selected.demand.score}<small>/100</small></strong></div><p>{selected.recommendation || demandCopy[selected.demand.level]}</p></div><h3>Parking information</h3>{selected.parking?.map(parking => <div className="parking-row" key={parking.id}><span>{icon('car', 20)}</span><div><b>{parking.name}</b><p>{parking.total_bays?.toLocaleString()} bays · {parking.rate_description}</p><small>{icon('clock', 14)} {parking.operating_hours}</small></div></div>)}<button className="navigate-button" onClick={() => requestNavigation(selected.id)}>Start planning this trip {icon('arrow', 18)}</button></div></aside>}
    {authMode && <AuthDialog mode={authMode} onModeChange={setAuthMode} onClose={() => setAuthMode(null)} onSuccess={handleAuthSuccess} />}
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
