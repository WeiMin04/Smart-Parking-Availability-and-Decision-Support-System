import React, { useEffect, useMemo, useState } from 'react';
import { adminRequest, apiFetch, errorMessage, readJson } from './api';
import type { Session, User } from './types';

type AdminView = 'reports' | 'dashboard' | 'demand' | 'interactions' | 'trips' | 'malls' | 'parking' | 'rates' | 'events' | 'users' | 'profile' | 'mall';
type LooseRecord = Record<string, any>;
type FormFieldEvent = React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>;

function asList(value: unknown): LooseRecord[] {
  return Array.isArray(value) ? value as LooseRecord[] : [];
}

function fieldSetter<T extends LooseRecord>(setForm: React.Dispatch<React.SetStateAction<T>>) {
  return (key: keyof T) => (event: FormFieldEvent) => setForm((current) => ({ ...current, [key]: event.target.value }));
}

function useDebouncedValue<T>(value: T, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function RefreshButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="text-link" onClick={onClick}>Refresh</button>;
}

const NAV: Array<[Exclude<AdminView, 'mall'>, string]> = [
  ['dashboard', 'Dashboard'],
  ['demand', 'Demand'],
  ['interactions', 'Interactions'],
  ['trips', 'Trips'],
  ['malls', 'Malls'],
  ['parking', 'Parking'],
  ['rates', 'Rates'],
  ['events', 'Events'],
  ['reports', 'Situation Reports'],
  ['users', 'Users'],
  ['profile', 'Profile']
];

const demandClass = (level?: string) => `demand-chip ${String(level || 'low').replace('_', '-')}`;
const confidenceLabel = (value?: string) => value === 'high' ? 'High confidence' : value === 'medium' ? 'Medium confidence' : 'Low confidence';
const pdiText = (value?: number | string | null) => (value == null || value === '' ? 'no estimate' : String(value));
const scoreText = (value?: number | string | null) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0';
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
};
const pressureText = (pressure?: LooseRecord | null) => {
  if (!pressure) return '0';
  return `${scoreText(pressure.proxy)} (${pressure.inbound || 0} inbound · ${pressure.occupying || 0} occupying · ${pressure.cancelled || 0} cancelled)`;
};

function DecisionChip({ decision }: { decision?: LooseRecord | null }) {
  if (!decision?.label) return <span>—</span>;
  return <em className={`admin-decision ${decision.action || ''}`}>{decision.label}</em>;
}
const formatWhen = (value?: string | number | Date | null) => {
  if (!value) return '—';
  try { return new Date(value).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' }); } catch { return '—'; }
};

function BarList({ items = [], labelKey = 'name', valueKey = 'count' }: { items?: LooseRecord[]; labelKey?: string; valueKey?: string }) {
  const max = Math.max(1, ...items.map((item) => Number(item[valueKey]) || 0));
  if (!items.length) return <p className="admin-empty">No data in this window yet.</p>;
  return (
    <ul className="admin-bars">
      {items.map((item) => {
        const value = Number(item[valueKey]) || 0;
        return (
          <li key={item.id || item[labelKey]}>
            <span>{item[labelKey]}</span>
            <span className="admin-bar" aria-hidden="true"><i style={{ width: `${(value / max) * 100}%` }} /></span>
            <b>{scoreText(value)}</b>
          </li>
        );
      })}
    </ul>
  );
}

function MixChart({ mix = {} }: { mix?: LooseRecord }) {
  const items = Object.entries(mix || {}).map(([label, count]) => ({ name: label.replace('_', ' '), count: Number(count) || 0 }));
  return <BarList items={items} />;
}

function LineChart({ points = [] }: { points?: LooseRecord[] }) {
  if (points.length < 2) return <BarList items={points.map((point) => ({ name: point.day, count: Number(point.count) || 0 }))} />;
  const width = 560;
  const height = 160;
  const max = Math.max(1, ...points.map((point) => Number(point.count) || 0));
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * (width - 24) + 12;
    const y = height - 18 - (((Number(point.count) || 0) / max) * (height - 36));
    return `${x},${y}`;
  }).join(' ');
  return (
    <svg className="admin-line" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Interaction trend">
      <polyline fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={coords} />
      {points.map((point, index) => {
        const x = (index / (points.length - 1)) * (width - 24) + 12;
        const y = height - 18 - (((Number(point.count) || 0) / max) * (height - 36));
        return <circle key={String(point.day)} cx={x} cy={y} r="3.5" />;
      })}
    </svg>
  );
}

function Funnel({ funnel = {} }: { funnel?: LooseRecord }) {
  const steps = [
    ['Search', funnel.searches],
    ['View', funnel.views],
    ['Plan', funnel.planning],
    ['Navigate', funnel.navigation],
    ['Arrive', funnel.arrivals]
  ];
  return (
    <ol className="admin-funnel">
      {steps.map(([label, value], index) => (
        <li key={label}>
          <b>{value ?? 0}</b>
          <span>{label}</span>
          {index < steps.length - 1 && <i aria-hidden="true">→</i>}
        </li>
      ))}
    </ol>
  );
}

function useAdminLoad(token: string | null | undefined, loader: () => Promise<LooseRecord>, deps: unknown[] = []) {
  const [data, setData] = useState<LooseRecord | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError('');
    loader().then((payload) => { if (!cancelled) setData(payload); }).catch((err: unknown) => {
      if (!cancelled) setError(errorMessage(err));
    });
    return () => { cancelled = true; };
  }, [token, reloadKey, ...deps]);
  return { data, error, reload: () => setReloadKey((value) => value + 1), setData };
}

function DashboardPage({ token, onOpenMall, onGo }: { token: string | null; onOpenMall: (id: number) => void; onGo: (view: AdminView) => void }) {
  const [sourceFilter, setSourceFilter] = useState<'all' | 'real' | 'synthetic'>('all');
  const { data, error, reload } = useAdminLoad(
    token,
    () => adminRequest(`/admin/summary?source=${sourceFilter}`, token),
    [sourceFilter]
  );
  const kpis = data?.kpis || {};
  const breakdown = data?.dataSourceBreakdown || {};
  const cards = [
    ['Users', kpis.totalUsers],
    ['Malls', kpis.totalMalls],
    ['Interactions today', kpis.interactionsToday],
    ['Last 1 hour', kpis.interactions1h],
    ['High crowding risk', kpis.highDemandMalls],
    ['Active trips', kpis.activeTrips],
    ['Arrived today', kpis.arrivedToday],
    ['Unread alerts', kpis.unreadNotifications]
  ];
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">OPERATOR OVERVIEW</p>
          <h2>System Overview</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <label htmlFor="admin-source-filter" style={{ fontSize: '0.85rem' }}>Data source:</label>
          <select
            id="admin-source-filter"
            value={sourceFilter}
            onChange={(event) => setSourceFilter(event.target.value as 'all' | 'real' | 'synthetic')}
          >
            <option value="all">All (Real + Synthetic)</option>
            <option value="real">Real only</option>
            <option value="synthetic">Synthetic / demo only</option>
          </select>
          <RefreshButton onClick={reload} />
        </div>
      </header>
      <p className="admin-disclaimer">{data?.disclaimer || 'Crowding-risk estimate from unique app users, time decay, and trip pressure. Not live occupancy.'}</p>
      {data && (
        <p className="admin-disclaimer">
          <b>Activity provenance:</b> Real interactions: {breakdown.real1h ?? 0} (1h) / {breakdown.realTotal ?? 0} (all time) · Synthetic demo samples: {breakdown.synthetic1h ?? 0} (1h) / {breakdown.syntheticTotal ?? 0} (all time).
        </p>
      )}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!data && !error && <p className="cold-start">Loading dashboard…</p>}
      {data && <>
        <div className="admin-kpis">
          {cards.map(([label, value]) => (
            <article key={label}><small>{label}</small><b>{value ?? 0}</b></article>
          ))}
        </div>
        <div className="admin-grid two">
          <article className="admin-card">
            <div className="admin-card-head">
              <h3>Current crowding-risk ranking</h3>
              <button type="button" className="text-link" onClick={() => onGo('demand')}>Open demand</button>
            </div>
            <ul className="admin-demand-list">
              {asList(data.demandRanking).map((mall) => (
                <li key={mall.id}>
                  <button type="button" onClick={() => onOpenMall(mall.id)}>
                    <span>
                      <b>{mall.name}</b>
                      <em className={demandClass(mall.level)}>{mall.label} · {pdiText(mall.score)}</em>
                    </span>
                    <span className="admin-bar" aria-hidden="true"><i className={mall.level?.replace('_', '-')} style={{ width: `${Number(mall.score) || 0}%` }} /></span>
                    <small>
                      Interest {scoreText(mall.interestScore)} · Trip pressure {scoreText(mall.tripPressure?.proxy)}
                      {' · '}
                      <DecisionChip decision={mall.decision} />
                      {' · 1h '}{mall.forecast?.label} · {mall.forecast?.score}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </article>
          <article className="admin-card">
            <div className="admin-card-head">
              <h3>Today’s interaction mix</h3>
              <button type="button" className="text-link" onClick={() => onGo('interactions')}>Open interactions</button>
            </div>
            <MixChart mix={data.interactionMixToday} />
          </article>
          <article className="admin-card">
            <div className="admin-card-head">
              <h3>Trip funnel today</h3>
              <button type="button" className="text-link" onClick={() => onGo('trips')}>Open trips</button>
            </div>
            <Funnel funnel={data.funnel} />
            <p className="admin-meta">Search→plan {data.funnel?.searchToPlanRate ?? 0}% · Plan→arrive {data.funnel?.planToArrivalRate ?? 0}%</p>
          </article>
          <article className="admin-card">
            <div className="admin-card-head">
              <h3>Today’s mall events</h3>
              <button type="button" className="text-link" onClick={() => onGo('events')}>Manage events</button>
            </div>
            {!data.todayEvents?.length && <p className="admin-empty">No events seeded for today.</p>}
            <ul className="admin-plain-list">
              {asList(data.todayEvents).map((event) => (
                <li key={event.id}><b>{event.mallName}</b><span>{event.title}</span></li>
              ))}
            </ul>
          </article>
        </div>
      </>}
    </section>
  );
}

function DemandPage({ token, onOpenMall }: { token: string | null; onOpenMall: (id: number) => void }) {
  const { data, error, reload } = useAdminLoad(token, () => adminRequest('/admin/analytics', token), []);
  const [city, setCity] = useState('all');
  const [band, setBand] = useState('all');
  const malls = asList(data?.malls);
  const cities = useMemo(() => [...new Set(malls.map((mall) => String(mall.city || '')).filter(Boolean))].sort(), [malls]);
  const visible = malls.filter((mall) => (
    (city === 'all' || mall.city === city)
    && (band === 'all' || mall.demand?.level === band)
  ));
  const highest = visible[0];
  const lowest = visible[visible.length - 1];
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">CROWDING-RISK ANALYTICS</p>
          <h2>Crowding-Risk Analytics</h2>
        </div>
        <RefreshButton onClick={reload} />
      </header>
      <p className="admin-disclaimer">{data?.disclaimer || 'Crowding-risk estimate from unique app users, time decay, and trip pressure. Not live occupancy or empty bays.'}</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {data && <>
        <div className="admin-grid two">
          <article className="admin-card">
            <h3>PDI interest trend · last 24 hours</h3>
            <p className="admin-card-note">Weighted search/view/nav/favourite signals across active lots. Not empty bays.</p>
            <LineChart points={asList(data.pdiTrend24h)} />
          </article>
          <article className="admin-card">
            <h3>Average lot interest · last 7 days</h3>
            <LineChart points={asList(data.pdiTrend7d)} />
          </article>
        </div>
        <article className="admin-card" style={{ marginTop: 16 }}>
          <h3>Highest crowding risk now</h3>
          <BarList items={asList(data.topDemand)} labelKey="name" valueKey="score" />
        </article>
        <div className="admin-filters" style={{ marginTop: 18 }}>
          <label>City
            <select value={city} onChange={(event) => setCity(event.target.value)}>
              <option value="all">All cities</option>
              {cities.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>Crowding-risk band
            <select value={band} onChange={(event) => setBand(event.target.value)}>
              <option value="all">All bands</option>
              <option value="low">Low</option>
              <option value="moderate">Moderate</option>
              <option value="high">High</option>
              <option value="very_high">Very high</option>
            </select>
          </label>
          {highest && <p>Highest: {highest.name} ({pdiText(highest.demand.score)})</p>}
          {lowest && visible.length > 1 && <p>Lowest: {lowest.name} ({pdiText(lowest.demand.score)})</p>}
        </div>
        <div className="analytics-table-wrap">
          <table className="analytics-table">
            <thead>
              <tr>
                <th>Mall</th>
                <th>Status</th>
                <th>City</th>
                <th>Crowding risk</th>
                <th>Forecast 1h</th>
                <th>Interest</th>
                <th>Trip pressure</th>
                <th>Decision</th>
                <th>Search×2</th>
                <th>View×3</th>
                <th>Nav×7</th>
                <th>Fav×1</th>
                <th>Search→Plan</th>
                <th>Confidence</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((mall) => (
                <tr key={mall.id}>
                  <td><button type="button" className="text-link" onClick={() => onOpenMall(mall.id)}>{mall.name}</button></td>
                  <td>{mall.status || 'active'}</td>
                  <td>{mall.city}</td>
                  <td>{mall.demand?.label} · {pdiText(mall.demand?.score)}</td>
                  <td>{mall.forecast?.label} · {pdiText(mall.forecast?.score)}</td>
                  <td>{scoreText(mall.demand?.interestScore)}</td>
                  <td>{scoreText(mall.demand?.tripPressure?.proxy)}</td>
                  <td><DecisionChip decision={mall.demand?.decision} /></td>
                  <td>{scoreText(mall.demand?.counts?.searches)}</td>
                  <td>{scoreText(mall.demand?.counts?.views)}</td>
                  <td>{scoreText(mall.demand?.counts?.navigationRequests)}</td>
                  <td>{scoreText(mall.demand?.counts?.favourites)}</td>
                  <td>{mall.funnel?.searchToPlanRate ?? 0}%</td>
                  <td>{confidenceLabel(mall.confidence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </section>
  );
}

function ReportsPage({ token, onNotice }: { token: string | null; onNotice: (notice: string) => void }) {
  const { data, error, reload } = useAdminLoad(token, () => adminRequest('/admin/reports', token));
  const [filter, setFilter] = useState('All');
  const [busy, setBusy] = useState(false);
  const reports = asList(data?.reports);
  const visible = reports.filter(report => filter === 'All' || report.status === filter);
  const labels: Record<string, string> = { traffic: 'Traffic', lot_closed: 'Closure', entrance_queue: 'Entrance queue', other: 'Other' };

  async function moderate(report: LooseRecord) {
    const hidden = report.status === 'Active';
    setBusy(true);
    try {
      await adminRequest(`/admin/reports/${report.id}`, token, { method: 'PATCH', body: JSON.stringify({ hidden }) });
      onNotice(hidden ? 'Report hidden from drivers.' : 'Report restored for drivers.');
    } catch (err) {
      onNotice(errorMessage(err));
    } finally {
      reload();
      setBusy(false);
    }
  }

  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">COMMUNITY NOTES</p>
          <h2>Situation Reports</h2>
          <p>Review the latest 100 driver reports. Notes expire after 45 minutes and do not affect crowding risk.</p>
        </div>
        <div className="admin-filters compact">
          <label>Status
            <select value={filter} onChange={event => setFilter(event.target.value)}>
              {['All', 'Active', 'Hidden', 'Expired'].map(status => <option key={status}>{status}</option>)}
            </select>
          </label>
          <button className="secondary-action" onClick={reload}>Refresh</button>
        </div>
      </header>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="analytics-table-wrap">
        <table className="analytics-table">
          <thead><tr><th>Car park</th><th>Category</th><th>Driver note</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {visible.map(report => (
              <tr key={report.id}>
                <td><strong>{report.mallName}</strong></td>
                <td>{labels[report.kind]}</td>
                <td style={{ overflowWrap: 'anywhere' }}>{report.detail || '—'}</td>
                <td>{formatWhen(report.createdAt)}</td>
                <td>{report.status}</td>
                <td>{report.status === 'Expired' ? '—' :
                  <button className="text-link" disabled={busy} onClick={() => moderate(report)}>
                    {report.status === 'Active' ? 'Hide' : 'Restore'}
                  </button>}
                </td>
              </tr>
            ))}
            {!visible.length && !error && <tr><td colSpan={6}>{data ? 'No matching reports.' : 'Loading reports…'}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InteractionsPage({ token }: { token: string | null }) {
  const [days, setDays] = useState(7);
  const { data, error } = useAdminLoad(token, () => adminRequest(`/admin/interactions?days=${days}`, token), [days]);
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">INTERACTION ANALYTICS</p>
          <h2>Driver Interaction Logs</h2>
        </div>
        <div className="admin-filters compact">
          <label>Window
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
            </select>
          </label>
        </div>
      </header>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {data && (
        <div className="admin-grid two">
          <article className="admin-card">
            <h3>Volume by type</h3>
            <MixChart mix={data.byType} />
          </article>
          <article className="admin-card">
            <h3>Trend</h3>
            <LineChart points={asList(data.trend)} />
          </article>
          <article className="admin-card">
            <h3>Most searched</h3>
            <BarList items={data.topMalls?.searched} />
          </article>
          <article className="admin-card">
            <h3>Most viewed</h3>
            <BarList items={data.topMalls?.viewed} />
          </article>
          <article className="admin-card">
            <h3>Most navigated</h3>
            <BarList items={data.topMalls?.navigated} />
          </article>
          <article className="admin-card">
            <h3>Most favourited</h3>
            <BarList items={data.topMalls?.favourited} />
          </article>
        </div>
      )}
    </section>
  );
}

function TripsPage({ token, onOpenMall }: { token: string | null; onOpenMall: (id: number) => void }) {
  const { data, error } = useAdminLoad(token, () => adminRequest('/admin/trips', token), []);
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">TRIP BEHAVIOUR</p>
          <h2>Trip Intent &amp; Funnel</h2>
        </div>
      </header>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {data && <>
        <div className="admin-kpis">
          <article><small>Active now</small><b>{data.active}</b></article>
          <article><small>Plan→navigate</small><b>{data.rates?.planToNavigationRate ?? 0}%</b></article>
          <article><small>Plan→arrive</small><b>{data.rates?.planToArrivalRate ?? 0}%</b></article>
          <article><small>Navigate→arrive</small><b>{data.rates?.navigationToArrivalRate ?? 0}%</b></article>
          <article><small>Cancel rate</small><b>{data.rates?.cancelRate ?? 0}%</b></article>
        </div>
        <div className="admin-grid two">
          <article className="admin-card">
            <h3>All-time status</h3>
            <MixChart mix={{ planning: data.allTime.PLANNING, navigating: data.allTime.NAVIGATING, arrived: data.allTime.ARRIVED, cancelled: data.allTime.CANCELLED }} />
          </article>
          <article className="admin-card">
            <h3>Created today</h3>
            <MixChart mix={{ planning: data.today.PLANNING, navigating: data.today.NAVIGATING, arrived: data.today.ARRIVED, cancelled: data.today.CANCELLED }} />
          </article>
        </div>
        <div className="analytics-table-wrap">
          <table className="analytics-table">
            <thead>
              <tr><th>Mall</th><th>Planning</th><th>Navigating</th><th>Arrived</th><th>Cancelled</th><th>Total</th></tr>
            </thead>
            <tbody>
              {asList(data.byMall).map((mall) => (
                <tr key={mall.id}>
                  <td><button type="button" className="text-link" onClick={() => onOpenMall(mall.id)}>{mall.name}</button></td>
                  <td>{mall.planning}</td>
                  <td>{mall.navigating}</td>
                  <td>{mall.arrived}</td>
                  <td>{mall.cancelled}</td>
                  <td>{mall.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </section>
  );
}

function MallInsightPage({ token, mallId, onBack }: { token: string | null; mallId: number; onBack: () => void }) {
  const { data, error } = useAdminLoad(token, () => adminRequest(`/admin/analytics/${mallId}`, token), [mallId]);
  const mall = data?.mall;
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">MALL DRILL-DOWN</p>
          <h2>{mall?.name || 'Mall intelligence'}</h2>
        </div>
        <button type="button" className="secondary-action" onClick={onBack}>Back</button>
      </header>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {data && <>
        <p className="admin-disclaimer">{mall.address}, {mall.city}{mall.openingHours ? ` · ${mall.openingHours}` : ''}{mall.status ? ` · ${mall.status}` : ''}</p>
        {mall.description && <p className="settings-lead">{mall.description}</p>}
        <div className="admin-kpis">
          <article><small>Crowding risk now</small><b>{pdiText(data.demand?.score)}</b><em className={demandClass(data.demand?.level)}>{data.demand?.label}</em></article>
          <article><small>Forecast 1h</small><b>{pdiText(data.forecast?.score)}</b><em>{data.forecast?.label}</em></article>
          <article><small>Interest + trip pressure</small><b>{scoreText(data.demand?.interestScore)} + {scoreText(data.demand?.tripPressure?.proxy)}</b></article>
          <article><small>Confidence</small><b>{confidenceLabel(data.confidence)}</b></article>
        </div>
        {(data.decision || data.demand?.decision) && (
          <div className={`leave-decision ${data.decision?.action || data.demand?.decision?.action || ''}`}>
            <b>{data.decision?.label || data.demand?.decision?.label}</b>
            <p>{data.decision?.text || data.demand?.decision?.text}</p>
          </div>
        )}
        <article className="admin-card" style={{ marginBottom: 16 }}>
          <h3>PDI interest trend · last 24 hours</h3>
          <p className="admin-card-note">Weighted interest for this lot only. Not a bay count.</p>
          <LineChart points={asList(data.pdiTrend24h)} />
        </article>
        <div className="admin-grid two">
          <article className="admin-card">
            <h3>Decayed unique interest (last 1 hour)</h3>
            <BarList items={[
              { name: 'Searches × 2', count: data.demand?.counts?.searches },
              { name: 'Views × 3', count: data.demand?.counts?.views },
              { name: 'Navigation × 7', count: data.demand?.counts?.navigationRequests },
              { name: 'Favourites × 1', count: data.demand?.counts?.favourites }
            ]} />
          </article>
          <article className="admin-card">
            <h3>Trip pressure</h3>
            <p className="admin-meta">{pressureText(data.demand?.tripPressure)}</p>
            <BarList items={[
              { name: 'Inbound trips × 8', count: data.demand?.tripPressure?.inbound },
              { name: 'Occupying (2h dwell) × 5', count: data.demand?.tripPressure?.occupying },
              { name: 'Cancelled × 4 (subtracted)', count: data.demand?.tripPressure?.cancelled }
            ]} />
          </article>
          <article className="admin-card">
            <h3>7-day funnel</h3>
            <Funnel funnel={data.funnel} />
          </article>
          <article className="admin-card">
            <h3>Trip activity</h3>
            <MixChart mix={data.tripActivity} />
          </article>
          <article className="admin-card">
            <h3>Parking facts</h3>
            {asList(data.parking).map((facility) => (
              <p key={facility.id}><b>{facility.name}</b> · {facility.layoutDescription || 'Layout not listed'} · {facility.totalBays || '—'} bays · {facility.rateDescription || 'No rate listed'}</p>
            ))}
            {!data.parking?.length && <p className="admin-empty">No parking facilities yet.</p>}
          </article>
        </div>
        <article className="admin-card">
          <h3>Recent activity</h3>
          <ul className="admin-plain-list">
            {asList(data.recentActivity).map((row) => (
              <li key={row.id}><b>{row.type}</b><span>{row.userName} · {formatWhen(row.createdAt)}</span></li>
            ))}
          </ul>
        </article>
      </>}
    </section>
  );
}

function UsersPage({ token, currentUserId, onNotice }: { token: string | null; currentUserId: number; onNotice: (notice: string) => void }) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 300);
  const { data, error, reload } = useAdminLoad(
    token,
    () => adminRequest(`/admin/users?q=${encodeURIComponent(debouncedQuery)}`, token),
    [debouncedQuery]
  );
  async function changeRole(user: LooseRecord, role: string) {
    try {
      await adminRequest(`/admin/users/${user.id}`, token, { method: 'PATCH', body: JSON.stringify({ role }) });
      onNotice(`${user.name} is now a ${role}.`);
      reload();
    } catch (err) {
      onNotice(errorMessage(err));
    }
  }
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">USER MANAGEMENT</p>
          <h2>User Accounts &amp; Roles</h2>
        </div>
        <input className="admin-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or email" />
      </header>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="analytics-table-wrap">
        <table className="analytics-table">
          <thead>
            <tr><th>Name</th><th>Email</th><th>Role</th><th>Created</th><th>Interactions</th><th>Trips</th><th>Last activity</th></tr>
          </thead>
          <tbody>
            {asList(data?.users).map((user) => (
              <tr key={user.id}>
                <td>{user.name}</td>
                <td>{user.email}</td>
                <td>
                  <select aria-label={`Role for ${user.name}`} value={user.role} onChange={(event) => changeRole(user, event.target.value)} disabled={Number(user.id) === Number(currentUserId) && user.role === 'admin'}>
                    <option value="driver">driver</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td>{formatWhen(user.createdAt)}</td>
                <td>{user.interactions}</td>
                <td>{user.trips}</td>
                <td>{formatWhen(user.lastActivity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MallForm({ mall, onCancel, onSave }: { mall?: LooseRecord | null; onCancel: () => void; onSave: (form: LooseRecord) => Promise<void> }) {
  const [form, setForm] = useState({
    name: mall?.name || '',
    address: mall?.address || '',
    city: mall?.city || '',
    openingHours: mall?.openingHours || '',
    description: mall?.description || '',
    latitude: mall?.latitude == null || mall?.latitude === '' ? '' : String(mall.latitude),
    longitude: mall?.longitude == null || mall?.longitude === '' ? '' : String(mall.longitude),
    status: mall?.status || 'active'
  });
  const [error, setError] = useState('');
  const set = fieldSetter(setForm);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await onSave({
        ...form,
        latitude: form.latitude === '' ? null : Number(form.latitude),
        longitude: form.longitude === '' ? null : Number(form.longitude)
      });
    } catch (err) { setError(errorMessage(err)); }
  }
  return (
    <form className="admin-form" onSubmit={submit}>
      <h3>{mall ? 'Edit mall' : 'Add mall'}</h3>
      <label>Name<input value={form.name} onChange={set('name')} required /></label>
      <label>Address<input value={form.address} onChange={set('address')} required /></label>
      <label>City<input value={form.city} onChange={set('city')} required /></label>
      <label>Opening hours<input value={form.openingHours} onChange={set('openingHours')} /></label>
      <label>Latitude
        <input
          type="number"
          step="any"
          min="-90"
          max="90"
          value={form.latitude}
          onChange={set('latitude')}
          placeholder="e.g. 3.0738"
        />
      </label>
      <label>Longitude
        <input
          type="number"
          step="any"
          min="-180"
          max="180"
          value={form.longitude}
          onChange={set('longitude')}
          placeholder="e.g. 101.6080"
        />
      </label>
      <label>Status
        <select value={form.status} onChange={set('status')}>
          <option value="active">active</option>
          <option value="inactive">inactive</option>
        </select>
      </label>
      <label>Description<textarea value={form.description} onChange={set('description')} rows={3} /></label>
      <p className="admin-card-note">Coordinates help map distance and nearby alternatives for admin-created lots. Leave blank if unknown.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="admin-form-actions">
        <button className="navigate-button" type="submit">Save</button>
        <button type="button" className="text-link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function MallsPage({ token, onOpenMall, onNotice }: { token: string | null; onOpenMall: (id: number) => void; onNotice: (notice: string) => void }) {
  const { data, error, reload } = useAdminLoad(token, () => adminRequest('/admin/malls', token), []);
  const [editing, setEditing] = useState<LooseRecord | null>(null);
  const [creating, setCreating] = useState(false);
  async function save(body: LooseRecord) {
    if (editing) await adminRequest(`/admin/malls/${editing.id}`, token, { method: 'PATCH', body: JSON.stringify(body) });
    else await adminRequest('/admin/malls', token, { method: 'POST', body: JSON.stringify(body) });
    onNotice(editing ? 'Mall updated.' : 'Mall added. Admin-created lots stay after restart; use inactive to hide them from drivers.');
    setEditing(null);
    setCreating(false);
    reload();
  }
  async function toggleStatus(mall: LooseRecord) {
    const next = mall.status === 'inactive' ? 'active' : 'inactive';
    try {
      await adminRequest(`/admin/malls/${mall.id}`, token, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      onNotice(next === 'inactive' ? `${mall.name} deactivated for drivers.` : `${mall.name} activated again.`);
      reload();
    } catch (err) {
      onNotice(errorMessage(err));
    }
  }
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">CAR PARK DIRECTORY</p>
          <h2>Car Park Directory</h2>
        </div>
        <button type="button" className="navigate-button" onClick={() => { setCreating(true); setEditing(null); }}>Add mall</button>
      </header>
      <p className="admin-disclaimer">Inactive lots stay in the database and admin tables, but drivers no longer see them. Restart no longer deletes admin-created lots.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {(creating || editing) && <MallForm mall={editing} onCancel={() => { setCreating(false); setEditing(null); }} onSave={save} />}
      <div className="analytics-table-wrap">
        <table className="analytics-table">
          <thead>
            <tr><th>Mall</th><th>Status</th><th>City</th><th>Coords</th><th>Hours</th><th>Parking</th><th></th></tr>
          </thead>
          <tbody>
            {asList(data?.malls).map((mall) => (
              <tr key={mall.id}>
                <td><button type="button" className="text-link" onClick={() => onOpenMall(mall.id)}>{mall.name}</button></td>
                <td>{mall.status || 'active'}</td>
                <td>{mall.city}</td>
                <td>{mall.latitude != null && mall.longitude != null ? `${Number(mall.latitude).toFixed(4)}, ${Number(mall.longitude).toFixed(4)}` : '—'}</td>
                <td>{mall.openingHours || '—'}</td>
                <td>{mall.parkingCount}</td>
                <td className="admin-row-actions">
                  <button type="button" className="text-link" onClick={() => { setEditing(mall); setCreating(false); }}>Edit</button>
                  <button type="button" className="text-link" onClick={() => toggleStatus(mall)}>
                    {mall.status === 'inactive' ? 'Activate' : 'Deactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ParkingForm({ item, malls, onCancel, onSave }: { item?: LooseRecord | null; malls: LooseRecord[]; onCancel: () => void; onSave: (form: LooseRecord) => Promise<void> }) {
  const [form, setForm] = useState({
    mallId: item?.mallId || malls[0]?.id || '',
    name: item?.name || '',
    totalBays: item?.totalBays ?? '',
    rateDescription: item?.rateDescription || '',
    operatingHours: item?.operatingHours || '',
    layoutDescription: item?.layoutDescription || '',
    status: item?.status || 'active'
  });
  const [error, setError] = useState('');
  const set = fieldSetter(setForm);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await onSave({
        ...form,
        mallId: Number(form.mallId),
        totalBays: form.totalBays === '' ? null : Number(form.totalBays)
      });
    } catch (err) { setError(errorMessage(err)); }
  }
  return (
    <form className="admin-form" onSubmit={submit}>
      <h3>{item ? 'Edit parking facility' : 'Add parking facility'}</h3>
      <label>Mall
        <select value={form.mallId} onChange={set('mallId')}>
          {malls.map((mall) => <option key={mall.id} value={mall.id}>{mall.name}</option>)}
        </select>
      </label>
      <label>Name<input value={form.name} onChange={set('name')} required /></label>
      <label>Levels / layout<input value={form.layoutDescription} onChange={set('layoutDescription')} placeholder="e.g. Basement B1 and B2" /></label>
      <label>Total bays<input type="number" min="0" value={form.totalBays} onChange={set('totalBays')} /></label>
      <label>Rate description<input value={form.rateDescription} onChange={set('rateDescription')} /></label>
      <label>Operating hours<input value={form.operatingHours} onChange={set('operatingHours')} /></label>
      <label>Status
        <select value={form.status} onChange={set('status')}>
          <option value="active">active</option>
          <option value="inactive">inactive</option>
        </select>
      </label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="admin-form-actions">
        <button className="navigate-button" type="submit">Save</button>
        <button type="button" className="text-link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function ParkingPage({ token, onNotice }: { token: string | null; onNotice: (notice: string) => void }) {
  const [mallFilter, setMallFilter] = useState('all');
  const parkingPath = mallFilter === 'all'
    ? '/admin/parking'
    : `/admin/parking?mallId=${encodeURIComponent(mallFilter)}`;
  const { data, error, reload } = useAdminLoad(token, () => adminRequest(parkingPath, token), [mallFilter]);
  const [malls, setMalls] = useState<LooseRecord[]>([]);
  const [editing, setEditing] = useState<LooseRecord | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    adminRequest('/admin/malls', token).then((payload) => setMalls(asList(payload.malls))).catch(() => {});
  }, [token]);
  async function save(body: LooseRecord) {
    if (editing) await adminRequest(`/admin/parking/${editing.id}`, token, { method: 'PATCH', body: JSON.stringify(body) });
    else await adminRequest('/admin/parking', token, { method: 'POST', body: JSON.stringify(body) });
    onNotice(editing ? 'Parking facility updated.' : 'Parking facility added.');
    setEditing(null);
    setCreating(false);
    reload();
  }
  async function toggleStatus(item: LooseRecord) {
    const next = item.status === 'inactive' ? 'active' : 'inactive';
    try {
      await adminRequest(`/admin/parking/${item.id}`, token, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      onNotice(next === 'inactive' ? `${item.name} deactivated.` : `${item.name} activated again.`);
      reload();
    } catch (err) {
      onNotice(errorMessage(err));
    }
  }
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">PARKING MANAGEMENT</p>
          <h2>Parking Facilities</h2>
        </div>
        <button type="button" className="navigate-button" onClick={() => { setCreating(true); setEditing(null); }}>Add facility</button>
      </header>
      <div className="admin-filters">
        <label>
          Mall
          <select value={mallFilter} onChange={(event) => setMallFilter(event.target.value)}>
            <option value="all">All malls</option>
            {malls.map((mall) => <option key={mall.id} value={mall.id}>{mall.name}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {(creating || editing) && <ParkingForm item={editing} malls={malls} onCancel={() => { setCreating(false); setEditing(null); }} onSave={save} />}
      <div className="analytics-table-wrap">
        <table className="analytics-table">
          <thead>
            <tr><th>Mall</th><th>Facility</th><th>Status</th><th>Layout</th><th>Bays</th><th>Rate</th><th>Hours</th><th></th></tr>
          </thead>
          <tbody>
            {asList(data?.parking).map((item) => (
              <tr key={item.id}>
                <td>{item.mallName}</td>
                <td>{item.name}</td>
                <td>{item.status || 'active'}</td>
                <td>{item.layoutDescription || '—'}</td>
                <td>{item.totalBays ?? '—'}</td>
                <td>{item.rateDescription || '—'}</td>
                <td>{item.operatingHours || '—'}</td>
                <td className="admin-row-actions">
                  <button type="button" className="text-link" onClick={() => { setEditing(item); setCreating(false); }}>Edit</button>
                  <button type="button" className="text-link" onClick={() => toggleStatus(item)}>
                    {item.status === 'inactive' ? 'Activate' : 'Deactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const VERIFICATION_OPTIONS: Array<[string, string]> = [
  ['official_verified', 'Official source verified'],
  ['operator_confirmed', 'Operator confirmed'],
  ['manually_curated', 'Manually curated'],
  ['user_reported', 'User reported'],
  ['needs_review', 'Needs review'],
  ['expired', 'Expired']
];
const verificationText = (value?: string) => VERIFICATION_OPTIONS.find(([key]) => key === value)?.[1] || value || '—';
const optionalNumber = (value: unknown) => (value === '' || value == null ? null : Number(value));

const verificationBadgeClass = (value?: string) => {
  if (value === 'needs_review') return 'rate-badge needs-review';
  if (value === 'expired') return 'rate-badge expired';
  if (value === 'official_verified' || value === 'operator_confirmed') return 'rate-badge confirmed';
  return 'rate-badge unverified';
};

function RateForm({ item, facilities, sources, onCancel, onSave }: { item?: LooseRecord | null; facilities: LooseRecord[]; sources: LooseRecord[]; onCancel: () => void; onSave: (form: LooseRecord) => Promise<void> }) {
  const [form, setForm] = useState({
    parkingFacilityId: item?.parkingFacilityId || facilities[0]?.id || '',
    sourceId: item?.sourceId || sources[0]?.id || '',
    verificationStatus: item?.verificationStatus || 'manually_curated',
    sourceReference: item?.sourceReference || '',
    lastVerifiedAt: item?.lastVerifiedAt || '',
    rateType: item?.rateType || 'hourly',
    dayType: item?.dayType || 'all_days',
    startTime: item?.startTime || '',
    endTime: item?.endTime || '',
    firstHourAmount: item?.firstHourAmount ?? '',
    subsequentHourAmount: item?.subsequentHourAmount ?? '',
    flatAmount: item?.flatAmount ?? '',
    dailyMaxAmount: item?.dailyMaxAmount ?? '',
    validFrom: item?.validFrom || '',
    validUntil: item?.validUntil || '',
    rateDescriptionOriginal: item?.rateDescriptionOriginal || '',
    notes: item?.notes || ''
  });
  const [steps, setSteps] = useState<Array<{ fromHour: string; toHour: string; amount: string }>>(
    asList(item?.steps).map((step) => ({ fromHour: String(step.fromHour), toHour: step.toHour == null ? '' : String(step.toHour), amount: String(step.amount) }))
  );
  const [force, setForce] = useState(false);
  const [error, setError] = useState('');
  const set = fieldSetter(setForm);
  const setStep = (index: number, key: 'fromHour' | 'toHour' | 'amount') => (event: React.ChangeEvent<HTMLInputElement>) =>
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, [key]: event.target.value } : step)));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await onSave({
        ...form,
        parkingFacilityId: Number(form.parkingFacilityId),
        sourceId: Number(form.sourceId),
        firstHourAmount: optionalNumber(form.firstHourAmount),
        subsequentHourAmount: optionalNumber(form.subsequentHourAmount),
        flatAmount: optionalNumber(form.flatAmount),
        dailyMaxAmount: optionalNumber(form.dailyMaxAmount),
        lastVerifiedAt: form.lastVerifiedAt || null,
        validFrom: form.validFrom || null,
        validUntil: form.validUntil || null,
        startTime: form.startTime || null,
        endTime: form.endTime || null,
        steps: steps.map((step) => ({ fromHour: optionalNumber(step.fromHour), toHour: optionalNumber(step.toHour), amount: optionalNumber(step.amount) })),
        ...(force ? { force: true } : {})
      });
    } catch (err) { setError(errorMessage(err)); }
  }
  const confirmed = form.verificationStatus === 'official_verified' || form.verificationStatus === 'operator_confirmed';
  return (
    <form className="admin-form admin-rate-form" onSubmit={submit} aria-labelledby="rate-form-title">
      <h3 id="rate-form-title">{item ? 'Edit parking rate' : 'Add parking rate'}</h3>

      <fieldset className="admin-fieldset">
        <legend>Facility &amp; Source</legend>
        <div className="admin-fieldset-grid">
          <label>Facility
            <select value={form.parkingFacilityId} onChange={set('parkingFacilityId')} disabled={Boolean(item)}>
              {facilities.map((facility) => <option key={facility.id} value={facility.id}>{facility.mallName} — {facility.name}</option>)}
            </select>
          </label>
          <label>Source record
            <select value={form.sourceId} onChange={set('sourceId')}>
              {sources.map((source) => <option key={source.id} value={source.id}>{source.name}{source.baseUrl ? '' : ' (no URL)'}</option>)}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset className="admin-fieldset">
        <legend>Verification Evidence</legend>
        <div className="admin-fieldset-grid">
          <label>Verification status
            <select value={form.verificationStatus} onChange={set('verificationStatus')}>
              {VERIFICATION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Last verified{confirmed ? ' (required)' : ''}<input type="date" value={form.lastVerifiedAt} onChange={set('lastVerifiedAt')} /></label>
          <label className="admin-span-2">Source reference{confirmed ? ' (required)' : ''}
            <input value={form.sourceReference} onChange={set('sourceReference')} placeholder="Official URL, document or correspondence reference" />
          </label>
        </div>
        {item && (
          <label className="admin-checkbox"><input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} /> Allow downgrading the verification status</label>
        )}
      </fieldset>

      <fieldset className="admin-fieldset">
        <legend>Tariff Schedule</legend>
        <div className="admin-fieldset-grid">
          <label>Rate type
            <select value={form.rateType} onChange={set('rateType')}>
              {['hourly', 'progressive', 'flat', 'daily_max', 'entry', 'overnight', 'other'].map((value) => <option key={value} value={value}>{value.replace('_', ' ')}</option>)}
            </select>
          </label>
          <label>Day type
            <select value={form.dayType} onChange={set('dayType')}>
              {['all_days', 'weekday', 'weekend', 'public_holiday'].map((value) => <option key={value} value={value}>{value.replace('_', ' ')}</option>)}
            </select>
          </label>
          <label>Applies from (HH:MM)<input type="time" value={form.startTime} onChange={set('startTime')} /></label>
          <label>Applies until (HH:MM)<input type="time" value={form.endTime} onChange={set('endTime')} /></label>
          <label>First hour (RM)<input type="number" min="0" step="0.01" value={form.firstHourAmount} onChange={set('firstHourAmount')} /></label>
          <label>Each later hour (RM)<input type="number" min="0" step="0.01" value={form.subsequentHourAmount} onChange={set('subsequentHourAmount')} /></label>
          <label>Flat amount (RM)<input type="number" min="0" step="0.01" value={form.flatAmount} onChange={set('flatAmount')} /></label>
          <label>Daily maximum (RM)<input type="number" min="0" step="0.01" value={form.dailyMaxAmount} onChange={set('dailyMaxAmount')} /></label>
        </div>
        <fieldset className="admin-steps">
          <legend>Tariff steps (hours from arrival)</legend>
          {steps.map((step, index) => (
            <div key={index} className="admin-step-row">
              <label>From hour<input type="number" min="0" step="1" value={step.fromHour} onChange={setStep(index, 'fromHour')} /></label>
              <label>To hour (blank = onwards)<input type="number" min="0" step="1" value={step.toHour} onChange={setStep(index, 'toHour')} /></label>
              <label>Amount (RM)<input type="number" min="0" step="0.01" value={step.amount} onChange={setStep(index, 'amount')} /></label>
              <button type="button" className="text-link" onClick={() => setSteps((current) => current.filter((_, i) => i !== index))} aria-label={`Remove step ${index + 1}`}>Remove</button>
            </div>
          ))}
          <button type="button" className="text-link" onClick={() => setSteps((current) => [...current, { fromHour: current.length ? current[current.length - 1].toHour : '0', toHour: '', amount: '' }])}>Add step</button>
        </fieldset>
      </fieldset>

      <fieldset className="admin-fieldset">
        <legend>Validity &amp; Notes</legend>
        <div className="admin-fieldset-grid">
          <label>Valid from<input type="date" value={form.validFrom} onChange={set('validFrom')} /></label>
          <label>Valid until<input type="date" value={form.validUntil} onChange={set('validUntil')} /></label>
          <label className="admin-span-2">Tariff as published<input value={form.rateDescriptionOriginal} onChange={set('rateDescriptionOriginal')} maxLength={500} /></label>
          <label className="admin-span-2">Notes<input value={form.notes} onChange={set('notes')} maxLength={500} /></label>
        </div>
      </fieldset>

      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="admin-form-actions">
        <button className="navigate-button" type="submit">Save rate</button>
        <button type="button" className="text-link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function RatesPage({ token, onNotice }: { token: string | null; onNotice: (notice: string) => void }) {
  const { data, error, reload } = useAdminLoad(token, () => adminRequest('/parking-rates/admin', token));
  const [facilities, setFacilities] = useState<LooseRecord[]>([]);
  const [sources, setSources] = useState<LooseRecord[]>([]);
  const [editing, setEditing] = useState<LooseRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  useEffect(() => {
    adminRequest('/admin/parking', token).then((payload) => setFacilities(asList(payload.parking))).catch(() => {});
    adminRequest<LooseRecord[]>('/parking-rates/sources', token).then((payload) => setSources(asList(payload))).catch(() => {});
  }, [token]);
  const coverage = data?.coverage || {};
  const rates = asList(data?.rates).filter((rate) => statusFilter === 'all' || rate.verificationStatus === statusFilter);
  async function save(body: LooseRecord) {
    if (editing) await adminRequest(`/parking-rates/${editing.id}`, token, { method: 'PATCH', body: JSON.stringify(body) });
    else await adminRequest('/parking-rates', token, { method: 'POST', body: JSON.stringify(body) });
    onNotice(editing ? 'Parking rate updated.' : 'Parking rate added.');
    setEditing(null);
    setCreating(false);
    reload();
  }
  async function deactivate(rate: LooseRecord) {
    try {
      await adminRequest(`/parking-rates/${rate.id}/deactivate`, token, { method: 'POST' });
      onNotice(`Rate for ${rate.mallName} deactivated.`);
      reload();
    } catch (err) {
      onNotice(errorMessage(err));
    }
  }
  const cards: Array<[string, unknown, string]> = [
    ['Active car parks', coverage.totalActiveCarParks, 'neutral'],
    ['With structured rates', coverage.carParksWithStructuredRates, 'confirmed'],
    ['Without structured rates', coverage.carParksWithoutStructuredRates, 'unverified'],
    ['Official source verified', coverage.officialSourceVerified, 'confirmed'],
    ['Operator confirmed', coverage.operatorConfirmed, 'confirmed'],
    ['Manually curated', coverage.manuallyCurated, 'unverified'],
    ['User reported', coverage.userReported, 'unverified'],
    ['Needs review', coverage.needsReview, 'needs-review'],
    ['Expired', coverage.expired, 'expired'],
    ['No source reference', coverage.withoutSourceReference, 'needs-review']
  ];
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">PARKING RATES</p>
          <h2>Parking Rates &amp; Verification</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <RefreshButton onClick={reload} />
          <button type="button" className="navigate-button" onClick={() => { setCreating(true); setEditing(null); }}>Add rate</button>
        </div>
      </header>
      <p className="admin-disclaimer">Only official-source or operator-confirmed rates count as confirmed, and both need a source reference. Rates marked “Needs review” or “Expired” are shown to drivers with that label and are not used for cost estimates.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {!data && !error && <p className="cold-start">Loading rates…</p>}
      {data && (
        <div className="admin-kpis admin-rate-kpis" aria-label="Rate coverage">
          {cards.map(([label, value, tone]) => (
            <article key={label} className={`kpi-tone-${tone}`}>
              <small>{label}</small>
              <b>{String(value ?? 0)}</b>
            </article>
          ))}
        </div>
      )}
      <div className="admin-filters">
        <label>
          Verification status
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All statuses</option>
            {VERIFICATION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {(creating || editing) && (
        <RateForm key={editing?.id || 'new'} item={editing} facilities={facilities} sources={sources} onCancel={() => { setCreating(false); setEditing(null); }} onSave={save} />
      )}
      <div className="analytics-table-wrap">
        <table className="analytics-table">
          <caption className="sr-only">Parking rates</caption>
          <thead>
            <tr><th>Car park</th><th>Rate</th><th>Day</th><th>Verification</th><th>Source</th><th>Last verified</th><th>Active</th><th></th></tr>
          </thead>
          <tbody>
            {rates.map((rate) => (
              <tr key={rate.id} className={rate.verificationStatus === 'needs_review' || rate.verificationStatus === 'expired' ? 'rate-row-attention' : ''}>
                <td>{rate.mallName}<br /><small>{rate.facilityName}</small></td>
                <td>{rate.summary}{rate.steps?.length ? <><br /><small>{rate.steps.length} step(s)</small></> : null}</td>
                <td>{String(rate.dayType || '').replace('_', ' ')}{rate.startTime ? ` ${rate.startTime}–${rate.endTime}` : ''}</td>
                <td>
                  <span className={verificationBadgeClass(rate.verificationStatus)}>{verificationText(rate.verificationStatus)}</span>
                  {rate.verificationStatus === 'needs_review' && rate.notes ? <><br /><small>{rate.notes}</small></> : null}
                </td>
                <td>{rate.sourceReference || rate.sourceUrl || rate.sourceName || '—'}</td>
                <td>{rate.lastVerifiedAt || '—'}</td>
                <td>{rate.isActive ? 'yes' : 'no'}</td>
                <td className="admin-row-actions">
                  <button type="button" className="text-link" onClick={() => { setEditing(rate); setCreating(false); }} aria-label={`Edit rate for ${rate.mallName}`}>Edit</button>
                  {rate.isActive && <button type="button" className="text-link" onClick={() => deactivate(rate)} aria-label={`Deactivate rate for ${rate.mallName}`}>Deactivate</button>}
                </td>
              </tr>
            ))}
            {!rates.length && data && <tr><td colSpan={8}>No rates match this filter.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function EventForm({ item, malls, onCancel, onSave }: { item?: LooseRecord | null; malls: LooseRecord[]; onCancel: () => void; onSave: (form: LooseRecord) => Promise<void> }) {
  const [form, setForm] = useState({
    mallId: item?.mallId || malls[0]?.id || '',
    title: item?.title || '',
    eventDate: item?.eventDate || new Date().toISOString().slice(0, 10)
  });
  const [error, setError] = useState('');
  const set = fieldSetter(setForm);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try { await onSave({ ...form, mallId: Number(form.mallId) }); } catch (err) { setError(errorMessage(err)); }
  }
  return (
    <form className="admin-form" onSubmit={submit}>
      <h3>{item ? 'Edit event' : 'Add event'}</h3>
      <label>Mall
        <select value={form.mallId} onChange={set('mallId')}>
          {malls.map((mall) => <option key={mall.id} value={mall.id}>{mall.name}</option>)}
        </select>
      </label>
      <label>Title<input value={form.title} onChange={set('title')} required /></label>
      <label>Date<input type="date" value={form.eventDate} onChange={set('eventDate')} required /></label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="admin-form-actions">
        <button className="navigate-button" type="submit">Save</button>
        <button type="button" className="text-link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function EventsPage({ token, onNotice }: { token: string | null; onNotice: (notice: string) => void }) {
  const [scope, setScope] = useState<'upcoming' | 'all'>('upcoming');
  const eventsPath = scope === 'upcoming' ? '/admin/events?upcoming=1' : '/admin/events';
  const { data, error, reload } = useAdminLoad(token, () => adminRequest(eventsPath, token), [scope]);
  const [malls, setMalls] = useState<LooseRecord[]>([]);
  const [editing, setEditing] = useState<LooseRecord | null>(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    adminRequest('/admin/malls', token).then((payload) => setMalls(asList(payload.malls))).catch(() => {});
  }, [token]);
  async function save(body: LooseRecord) {
    if (editing) await adminRequest(`/admin/events/${editing.id}`, token, { method: 'PATCH', body: JSON.stringify(body) });
    else await adminRequest('/admin/events', token, { method: 'POST', body: JSON.stringify(body) });
    onNotice(editing ? 'Event updated.' : 'Event added.');
    setEditing(null);
    setCreating(false);
    reload();
  }
  async function remove(item: LooseRecord) {
    if (!window.confirm(`Remove “${item.title}” from ${item.mallName}?`)) return;
    try {
      await adminRequest(`/admin/events/${item.id}`, token, { method: 'DELETE' });
      onNotice('Event removed.');
      reload();
    } catch (err) {
      onNotice(errorMessage(err));
    }
  }
  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">MALL EVENTS</p>
          <h2>{scope === 'upcoming' ? 'Upcoming Mall Events' : 'All Mall Events'}</h2>
        </div>
        <button type="button" className="navigate-button" onClick={() => { setCreating(true); setEditing(null); }}>Add event</button>
      </header>
      <div className="admin-filters">
        <label>
          Show
          <select value={scope} onChange={(event) => setScope(event.target.value as 'upcoming' | 'all')}>
            <option value="upcoming">Upcoming</option>
            <option value="all">All events</option>
          </select>
        </label>
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {(creating || editing) && <EventForm item={editing} malls={malls} onCancel={() => { setCreating(false); setEditing(null); }} onSave={save} />}
      <div className="analytics-table-wrap">
        <table className="analytics-table">
          <thead>
            <tr><th>Date</th><th>Mall</th><th>Title</th><th></th></tr>
          </thead>
          <tbody>
            {asList(data?.events).map((item) => (
              <tr key={item.id}>
                <td>{item.eventDate}</td>
                <td>{item.mallName}</td>
                <td>{item.title}</td>
                <td>
                  <button type="button" className="text-link" onClick={() => { setEditing(item); setCreating(false); }}>Edit</button>
                  {' '}
                  <button type="button" className="text-link" onClick={() => remove(item)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AdminProfilePage({ user, token, onUpdated, onNotice }: { user: User; token: string | null; onUpdated: (session: Session) => void; onNotice: (notice: string) => void }) {
  const [name, setName] = useState(user.name || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  useEffect(() => { setName(user.name || ''); }, [user.name]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setProfileError('');
    if (!name.trim()) return setProfileError('Enter your name.');
    try {
      const response = await apiFetch('/auth/profile', { method: 'PATCH', body: JSON.stringify({ name: name.trim() }) }, token);
      const data = await readJson<{ message?: string; token?: string | null; user?: User }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to update your profile.');
      onUpdated({ token: data.token || token, user: data.user || user });
      onNotice('Your profile was updated.');
    } catch (err) {
      setProfileError(errorMessage(err));
    }
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordError('');
    if (newPassword.length < 8) return setPasswordError('Use a new password with at least 8 characters.');
    if (newPassword !== confirmPassword) return setPasswordError('New passwords do not match.');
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
    }
  }

  return (
    <section className="admin-page">
      <header className="admin-heading">
        <div>
          <p className="overline">ADMIN PROFILE</p>
          <h2>Administrator Profile</h2>
        </div>
      </header>
      <div className="settings-grid">
        <form className="settings-card auth-form" onSubmit={saveProfile}>
          <h3>Profile</h3>
          <label htmlFor="admin-name">Name</label>
          <input id="admin-name" value={name} onChange={(event) => setName(event.target.value)} />
          <label htmlFor="admin-email">Email</label>
          <input id="admin-email" value={user.email || ''} readOnly />
          {profileError && <p className="auth-error" role="alert">{profileError}</p>}
          <button className="navigate-button" type="submit">Save profile</button>
        </form>
        <form className="settings-card auth-form" onSubmit={savePassword}>
          <h3>Change password</h3>
          <label htmlFor="admin-current">Current password</label>
          <input id="admin-current" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          <label htmlFor="admin-new">New password</label>
          <input id="admin-new" type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          <label htmlFor="admin-confirm">Confirm new password</label>
          <input id="admin-confirm" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          {passwordError && <p className="auth-error" role="alert">{passwordError}</p>}
          <button className="navigate-button" type="submit">Update password</button>
        </form>
      </div>
    </section>
  );
}

export function AdminApp({ user, token, notice, onNotice, onSignOut, onUpdated, initialView = 'dashboard' }: { user: User; token: string | null; notice: string; onNotice: (notice: string) => void; onSignOut: () => void; onUpdated: (session: Session) => void; initialView?: AdminView }) {
  const [view, setView] = useState<AdminView>(initialView);
  const [mallId, setMallId] = useState<number | null>(initialView === 'mall' ? 1 : null);

  function go(next: AdminView, id?: number | null) {
    setView(next);
    if (next !== 'mall') setMallId(null);
    if (id != null) setMallId(id);
  }

  function openMall(id: number) {
    setMallId(id);
    setView('mall');
  }

  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <p className="admin-brand"><span>P</span>Parkwise Admin</p>
        <p className="admin-user">{user.name}<small>{user.email || 'Administrator'}</small></p>
        <nav aria-label="Administrator">
          {NAV.map(([key, label]) => (
            <button type="button" key={key} className={view === key ? 'active' : ''} onClick={() => go(key)}>{label}</button>
          ))}
        </nav>
        <button type="button" className="admin-signout" onClick={onSignOut}>Sign out</button>
      </aside>
      <div className="admin-main">
        {notice && <div className="notice" role="status">{notice}<button onClick={() => onNotice('')} aria-label="Dismiss notification">×</button></div>}
        {view === 'dashboard' && <DashboardPage token={token} onOpenMall={openMall} onGo={go} />}
        {view === 'demand' && <DemandPage token={token} onOpenMall={openMall} />}
        {view === 'reports' && <ReportsPage token={token} onNotice={onNotice} />}
        {view === 'interactions' && <InteractionsPage token={token} />}
        {view === 'trips' && <TripsPage token={token} onOpenMall={openMall} />}
        {view === 'mall' && mallId && <MallInsightPage token={token} mallId={mallId} onBack={() => go('demand')} />}
        {view === 'users' && <UsersPage token={token} currentUserId={user.id} onNotice={onNotice} />}
        {view === 'malls' && <MallsPage token={token} onOpenMall={openMall} onNotice={onNotice} />}
        {view === 'parking' && <ParkingPage token={token} onNotice={onNotice} />}
        {view === 'rates' && <RatesPage token={token} onNotice={onNotice} />}
        {view === 'events' && <EventsPage token={token} onNotice={onNotice} />}
        {view === 'profile' && <AdminProfilePage user={user} token={token} onUpdated={onUpdated} onNotice={onNotice} />}
      </div>
    </div>
  );
}
