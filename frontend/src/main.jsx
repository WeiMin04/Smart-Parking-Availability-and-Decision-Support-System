import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
const sampleMalls = [
  { id: 1, name: 'Mid Valley Megamall', city: 'Kuala Lumpur', address: 'Lingkaran Syed Putra', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 28, level: 'moderate', label: 'Moderate demand' } },
  { id: 2, name: 'Sunway Pyramid', city: 'Petaling Jaya', address: '3 Jalan PJS 11/15', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 16, level: 'low', label: 'Low demand' } },
  { id: 3, name: '1 Utama Shopping Centre', city: 'Petaling Jaya', address: '1 Lebuh Bandar Utama', opening_hours: '10:00 AM - 10:00 PM', demand: { score: 65, level: 'high', label: 'High demand' } }
];

const icon = (name, size = 20) => {
  const paths = {
    search: <><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></>, pin: <><path d="M12 21s7-5.2 7-12a7 7 0 1 0-14 0c0 6.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></>, car: <><path d="M5 16 6.5 9h11L19 16"/><path d="M3 16h18v3H3zM6 19v2m12-2v2"/><circle cx="7.5" cy="15" r="1"/><circle cx="16.5" cy="15" r="1"/></>, arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>, clock: <><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></>, spark: <path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/>, bookmark: <path d="M7 4h10v17l-5-3-5 3V4Z"/>, close: <><path d="m7 7 10 10M17 7 7 17"/></>
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
};
const demandCopy = { low: 'A quieter time to arrive.', moderate: 'Plan for a little extra time.', high: 'Consider arriving earlier.', very_high: 'Try another time or mall.' };
const demandClass = (level) => `demand-chip ${level?.replace('_', '-') || 'low'}`;

function App() {
  const [malls, setMalls] = useState(sampleMalls);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState([]);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    fetch(`${API}/malls`).then(r => r.ok ? r.json() : Promise.reject()).then(setMalls).catch(() => setNotice('Showing sample mall data while the API is unavailable.')).finally(() => setLoading(false));
  }, []);
  const filteredMalls = useMemo(() => malls.filter(mall => `${mall.name} ${mall.city}`.toLowerCase().includes(query.toLowerCase())), [malls, query]);
  async function openMall(id) {
    const fallback = malls.find(mall => mall.id === id);
    try {
      const response = await fetch(`${API}/malls/${id}`);
      if (!response.ok) throw new Error();
      setSelected(await response.json());
      fetch(`${API}/malls/${id}/interactions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'view' }) });
    } catch {
      setSelected({ ...fallback, description: 'Parking information for this shopping destination.', recommendation: demandCopy[fallback.demand.level], parking: [{ id: 1, name: 'Main mall car park', total_bays: 3200, rate_description: 'Rates vary by visit duration', operating_hours: fallback.opening_hours }] });
    }
  }
  function toggleSaved(id) { setSaved(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id]); }
  function requestNavigation(id) {
    fetch(`${API}/malls/${id}/interactions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'navigation' }) }).catch(() => {});
    setNotice('Navigation request saved. Open your preferred maps app to start directions.');
  }
  const bestChoice = [...malls].sort((a, b) => a.demand.score - b.demand.score)[0];
  return <div className="app-shell">
    <nav className="topbar" aria-label="Primary navigation"><a className="brand" href="#home"><span>{icon('car', 22)}</span>Parkwise</a><div className="nav-links"><a href="#explore">Explore</a><a href="#how-it-works">How it works</a></div><button className="profile-button" aria-label="Open profile">WM</button></nav>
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
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
