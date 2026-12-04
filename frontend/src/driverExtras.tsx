import React, { useEffect, useId, useRef, useState } from 'react';
import { apiFetch, errorMessage, readJson } from './api';
import type { CompareItem, Demand, DemandLevel, Mall, Session, StructuredRate, User, VisitingTime } from './types';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
// Dialogs can stack (trip conflict over mall details); only the topmost one handles keys.
const openModals: HTMLElement[] = [];

/**
 * Modal dialog shell: moves focus inside on open, keeps Tab/Shift+Tab inside,
 * closes on Escape, and returns focus to the element that opened it.
 */
export function ModalFrame({
  labelledBy,
  onClose,
  children
}: {
  labelledBy: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = ref.current;
    if (node) openModals.push(node);
    const focusables = () => (node ? [...node.querySelectorAll<HTMLElement>(FOCUSABLE)] : []);
    (focusables()[0] || node)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== node) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !node.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !node.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const index = node ? openModals.lastIndexOf(node) : -1;
      if (index >= 0) openModals.splice(index, 1);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <aside ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>
      {children}
    </aside>
  );
}

export function SeeMoreList<T>({
  items,
  previewCount = 3,
  expanded,
  onToggle,
  renderItem,
  moreLabel = 'See More',
  lessLabel = 'Show Less'
}: {
  items: T[];
  previewCount?: number;
  expanded: boolean;
  onToggle: () => void;
  renderItem: (item: T, index: number) => JSX.Element;
  moreLabel?: string;
  lessLabel?: string;
}) {
  const visible = expanded ? items : items.slice(0, previewCount);
  const hasMore = items.length > previewCount;
  return (
    <>
      {visible.map((item, index) => renderItem(item, index))}
      {hasMore && (
        <button type="button" className="see-more-button" aria-expanded={expanded} onClick={onToggle}>
          {expanded ? lessLabel : `${moreLabel} (${items.length - previewCount} more)`}
        </button>
      )}
    </>
  );
}

function formatConfidence(confidence?: string | null) {
  if (!confidence) return null;
  if (confidence === 'high') return 'High confidence';
  if (confidence === 'medium') return 'Medium confidence';
  if (confidence === 'low') return 'Low confidence';
  return confidence;
}

function levelClass(level?: DemandLevel | null) {
  return String(level || 'insufficient_data').replace('_', '-');
}

export function EstimatedCrowdingBlock({
  demand,
  score,
  level,
  label,
  confidence,
  sufficientData,
  compact = false
}: {
  demand?: Demand | null;
  score?: number | null;
  level?: DemandLevel | null;
  label?: string | null;
  confidence?: string | null;
  sufficientData?: boolean;
  compact?: boolean;
}) {
  const effectiveScore = demand ? demand.score : score;
  const effectiveLevel = demand ? demand.level : level;
  const effectiveLabel = demand ? demand.label : label;
  const effectiveConfidence = demand ? demand.confidence : confidence;
  const hasValidScore = effectiveScore != null && Number.isFinite(Number(effectiveScore));
  const isSufficient = (demand ? demand.sufficientData !== false : sufficientData !== false) && hasValidScore;
  const safeScore = isSufficient ? Math.max(0, Math.min(100, Number(effectiveScore))) : 0;
  const confText = formatConfidence(effectiveConfidence);

  return (
    <div className={`crowding-block ${compact ? 'compact' : ''}`}>
      <div className="crowding-block-head">
        <span className="crowding-block-title">Estimated Crowding Risk</span>
        <span className={`demand-chip ${levelClass(isSufficient ? effectiveLevel : 'insufficient_data')}`}>
          <i /> {effectiveLabel || (isSufficient ? 'Estimated' : 'Insufficient data')}
        </span>
      </div>
      <div className="crowding-block-score-row">
        {isSufficient ? (
          <strong className="crowding-score">
            {safeScore}<small>/100 PDI</small>
          </strong>
        ) : (
          <strong className="crowding-score no-estimate">No estimate</strong>
        )}
        {isSufficient && confText && <span className="crowding-confidence">{confText}</span>}
      </div>
      {isSufficient ? (
        <div className="demand-meter" title={`Estimated Crowding Risk score ${safeScore} of 100`} aria-hidden="true">
          <span className={`demand-meter-fill ${levelClass(effectiveLevel)}`} style={{ width: `${safeScore}%` }} />
        </div>
      ) : (
        <div className="demand-meter insufficient" title="Not enough activity data to estimate crowding risk" aria-hidden="true" />
      )}
      <p className="crowding-explanation">
        {isSufficient
          ? 'Based on recent recorded parking-related activity.'
          : 'Not enough activity data to estimate crowding risk.'}
      </p>
    </div>
  );
}

export function RateProvenance({ rate }: { rate?: StructuredRate | null }) {
  if (!rate) return <p className="rate-footnote">Rate unavailable</p>;
  if (!rate.available) return <p className="rate-footnote">{rate.freshnessLabel || 'Rate not verified'}</p>;
  return (
    <p className="rate-footnote">
      {rate.summary}
      {rate.sourceName ? ` · Source: ${rate.sourceName}` : ''}
      {rate.lastVerifiedAt ? ` · Verified ${rate.lastVerifiedAt}` : ''}
      {rate.freshnessLabel ? ` · ${rate.freshnessLabel}` : ''}
    </p>
  );
}

export function VisitingTimeBlock({ visitingTime }: { visitingTime?: VisitingTime | null }) {
  if (!visitingTime) return null;
  return (
    <div className="visiting-time-card">
      <small>Suggested visiting time</small>
      <strong>{visitingTime.label}</strong>
      <p>{visitingTime.explanation}</p>
      {visitingTime.confidence && <em>Confidence: {visitingTime.confidence}</em>}
    </div>
  );
}

export function PreferencesModal({
  user,
  token,
  malls,
  onUpdated,
  onNotice,
  onClose
}: {
  user: User;
  token: string | null;
  malls: Mall[];
  onUpdated: (session: Session) => void;
  onNotice: (notice: string) => void;
  onClose: () => void;
}) {
  const [usualMallId, setUsualMallId] = useState(user.usualMallId ? String(user.usualMallId) : '');
  const [preferredMaxCost, setPreferredMaxCost] = useState(user.preferredMaxCost != null ? String(user.preferredMaxCost) : '');
  const [preferredMaxDistanceKm, setPreferredMaxDistanceKm] = useState(user.preferredMaxDistanceKm != null ? String(user.preferredMaxDistanceKm) : '');
  const [preferLowCrowding, setPreferLowCrowding] = useState(Boolean(user.preferLowCrowding));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (preferredMaxCost !== '' && (!Number.isFinite(Number(preferredMaxCost)) || Number(preferredMaxCost) < 0)) {
      return setError('Enter a valid maximum parking cost (0 or higher).');
    }
    if (preferredMaxDistanceKm !== '' && (!Number.isFinite(Number(preferredMaxDistanceKm)) || Number(preferredMaxDistanceKm) < 0)) {
      return setError('Enter a valid maximum travel distance (0 or higher).');
    }
    setSaving(true);
    try {
      const response = await apiFetch('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: user.name,
          usualMallId: usualMallId ? Number(usualMallId) : null,
          preferredMaxCost: preferredMaxCost === '' ? null : Number(preferredMaxCost),
          preferredMaxDistanceKm: preferredMaxDistanceKm === '' ? null : Number(preferredMaxDistanceKm),
          preferLowCrowding
        })
      }, token);
      const data = await readJson<{ message?: string; token?: string; user?: User }>(response);
      if (!response.ok) throw new Error(data.message || 'Unable to save your parking preferences.');
      onUpdated({ token: data.token || token, user: data.user || user });
      onNotice('Your parking preferences were saved.');
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Unable to save your parking preferences.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalFrame labelledBy="preferences-modal-title" onClose={onClose}>
      <div className="detail-panel auth-panel">
        <button type="button" className="dialog-close" onClick={onClose} aria-label="Close preferences">×</button>
        <p className="overline">PREFERENCES</p>
        <h2 id="preferences-modal-title">Manage Parking Preferences</h2>
        <p className="auth-lead">Set optional preferences to tailor your Recommended for You suggestions and comparison highlights.</p>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="pref-usual-mall">Usual / preferred car park</label>
          <select id="pref-usual-mall" value={usualMallId} onChange={(e) => setUsualMallId(e.target.value)}>
            <option value="">No usual car park</option>
            {malls.map((mall) => (
              <option key={mall.id} value={mall.id}>{mall.name}</option>
            ))}
          </select>
          <label htmlFor="pref-max-cost">Maximum parking cost (RM)</label>
          <input
            id="pref-max-cost"
            inputMode="decimal"
            value={preferredMaxCost}
            onChange={(e) => setPreferredMaxCost(e.target.value)}
            placeholder="e.g. 15"
          />
          <label htmlFor="pref-max-distance">Maximum travel distance (km)</label>
          <input
            id="pref-max-distance"
            inputMode="decimal"
            value={preferredMaxDistanceKm}
            onChange={(e) => setPreferredMaxDistanceKm(e.target.value)}
            placeholder="e.g. 5"
          />
          <label className="checkbox-row" htmlFor="pref-low-crowding">
            <input
              id="pref-low-crowding"
              type="checkbox"
              checked={preferLowCrowding}
              onChange={(e) => setPreferLowCrowding(e.target.checked)}
            />
            Prefer less crowded parking
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="preferences-modal-actions">
            <button type="submit" className="navigate-button" disabled={saving}>
              {saving ? 'Saving…' : 'Save Preferences'}
            </button>
            <button type="button" className="secondary-action" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </ModalFrame>
  );
}

export function CompareTray({
  ids,
  names,
  hidden = false,
  onOpen,
  onClear,
  onRemove
}: {
  ids: number[];
  names: Record<number, string>;
  hidden?: boolean;
  onOpen: () => void;
  onClear: () => void;
  onRemove: (id: number) => void;
}) {
  if (!ids.length) return null;
  return (
    <div className={`compare-tray ${hidden ? 'is-hidden' : ''}`} role="region" aria-label="Comparison shortlist" aria-hidden={hidden || undefined}>
      <div>
        <strong>Compare ({ids.length}/3)</strong>
        <div className="compare-chips">
          {ids.map((id) => (
            <button type="button" key={id} className="compare-chip" onClick={() => onRemove(id)}>
              {names[id] || `Car park ${id}`} ×
            </button>
          ))}
        </div>
      </div>
      <div className="compare-tray-actions">
        <button type="button" className="secondary-action" disabled={ids.length < 2} onClick={onOpen}>
          Compare
        </button>
        <button type="button" className="text-link compare-clear" onClick={onClear}>Clear</button>
      </div>
    </div>
  );
}

function evaluatePreferenceMatch(
  item: CompareItem,
  prefs?: { preferredMaxCost?: number | null; preferredMaxDistanceKm?: number | null; preferLowCrowding?: boolean | number | null } | null
): string {
  if (!prefs) return 'No preferences set';
  const hasCost = prefs.preferredMaxCost != null && Number.isFinite(Number(prefs.preferredMaxCost));
  const hasDist = prefs.preferredMaxDistanceKm != null && Number.isFinite(Number(prefs.preferredMaxDistanceKm));
  const wantsLow = Boolean(prefs.preferLowCrowding);
  if (!hasCost && !hasDist && !wantsLow) return 'No preferences set';

  const notes: string[] = [];
  if (hasCost) {
    const maxCost = Number(prefs.preferredMaxCost);
    if (item.estimatedCost?.available && item.estimatedCost.amount != null) {
      notes.push(item.estimatedCost.amount <= maxCost ? `Within RM${maxCost} budget` : `Above RM${maxCost} budget`);
    } else {
      notes.push('Cost not available to check');
    }
  }
  if (hasDist) {
    const maxDist = Number(prefs.preferredMaxDistanceKm);
    const dist = item.route?.routeDistanceKm ?? item.distanceKm;
    if (dist != null && Number.isFinite(Number(dist))) {
      notes.push(Number(dist) <= maxDist ? `Within ${maxDist} km` : `Over ${maxDist} km`);
    } else {
      notes.push('Distance not available to check');
    }
  }
  if (wantsLow) {
    if (item.crowdingScore != null) {
      notes.push(item.crowdingScore <= 45 ? 'Matches lower crowding preference' : 'Higher crowding risk');
    } else {
      notes.push('Crowding risk not available');
    }
  }
  return notes.join(' · ');
}

function inferCrowdingLevel(score?: number | null, label?: string | null): DemandLevel {
  if (score == null) return 'insufficient_data';
  const lower = String(label || '').toLowerCase();
  if (lower.includes('very high')) return 'very_high';
  if (lower.includes('high')) return 'high';
  if (lower.includes('moderate')) return 'moderate';
  if (lower.includes('low')) return 'low';
  if (score >= 75) return 'very_high';
  if (score >= 55) return 'high';
  if (score >= 30) return 'moderate';
  return 'low';
}

export function CompareModal({
  items,
  loading,
  error,
  durationMinutes,
  userPreferences,
  onDurationChange,
  onRemove,
  onClose
}: {
  items: CompareItem[];
  loading: boolean;
  error: string;
  durationMinutes: number;
  userPreferences?: { preferredMaxCost?: number | null; preferredMaxDistanceKm?: number | null; preferLowCrowding?: boolean | number | null } | null;
  onDurationChange: (minutes: number) => void;
  onRemove?: (id: number) => void;
  onClose: () => void;
}) {
  const durations = [
    { minutes: 60, label: '1 hr' },
    { minutes: 120, label: '2 hrs' },
    { minutes: 180, label: '3 hrs' },
    { minutes: 240, label: '4 hrs' },
    { minutes: 360, label: '6 hrs' },
    { minutes: 600, label: '10 hrs' }
  ];
  return (
    <ModalFrame labelledBy="compare-title" onClose={onClose}>
      <div className="detail-panel compare-panel">
        <button type="button" className="dialog-close" onClick={onClose} aria-label="Close comparison">×</button>
        <p className="overline">COMPARE</p>
        <h2 id="compare-title">Compare Parking Options</h2>
        <p className="settings-lead">Side-by-side view of up to 3 car parks. Estimated Crowding Risk is based on recent recorded parking-related activity, not vacant bay counts. Missing values remain “Not available”.</p>
        <div className="compare-duration">
          <label htmlFor="compare-duration-select"><b>Intended stay:</b></label>
          <select
            id="compare-duration-select"
            value={durationMinutes}
            onChange={(event) => onDurationChange(Number(event.target.value))}
          >
            {durations.map((option) => (
              <option key={option.minutes} value={option.minutes}>{option.label}</option>
            ))}
          </select>
        </div>
        {!loading && items[0]?.estimatedCost?.holidayNote && (
          <p className="rate-footnote">{items[0].estimatedCost.holidayNote}</p>
        )}
        {loading && <p className="empty-state">Loading comparison…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!loading && !error && (
          <div className="compare-grid">
            {items.map((item) => (
              <article key={item.id} className="compare-column">
                <h3>{item.name}</h3>
                <p className="compare-address">{item.address}, {item.city}</p>
                <EstimatedCrowdingBlock
                  compact
                  score={item.crowdingScore}
                  level={inferCrowdingLevel(item.crowdingScore, item.crowdingLabel)}
                  label={item.crowdingLabel || 'Insufficient data'}
                  sufficientData={item.crowdingScore != null}
                />
                <p>
                  <b>Estimated cost ({Math.round(durationMinutes / 60)}h):</b>{' '}
                  {item.estimatedCost?.available
                    ? `${item.estimatedCost.formatted} (${item.estimatedCost.basis})`
                    : 'Not available'}
                </p>
                {item.estimatedCost?.available && (
                  <p className="rate-footnote">
                    {item.estimatedCost.verified ? 'Confirmed rate' : 'Rate not officially verified'} — {item.estimatedCost.disclaimer}
                  </p>
                )}
                {item.estimatedCost && !item.estimatedCost.available && item.estimatedCost.reason && (
                  <p className="rate-footnote">{item.estimatedCost.reason}</p>
                )}
                <p><b>Parking rate:</b> {item.structuredRate?.summary || item.parking_rate || 'Not available'}</p>
                <p className="rate-footnote">{item.structuredRate?.freshnessLabel || 'Rate source not available'}</p>
                <p><b>Distance:</b> {item.route?.distanceLabel || (item.distanceKm != null ? `Straight-line ${item.distanceKm} km` : 'Not available')}</p>
                <p><b>ETA:</b> {item.route?.etaLabel || item.route?.message || 'Not available'}</p>
                <p><b>Suggested visiting time:</b> {item.visitingTime?.label || 'Not available'}</p>
                <p><b>Preferences match:</b> {evaluatePreferenceMatch(item, userPreferences)}</p>
                {onRemove && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => onRemove(item.id)}
                    aria-label={`Remove from compare: ${item.name}`}
                  >
                    Remove from compare
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

export function UserGuideModal({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const sections = [
    {
      title: '1. Getting Started',
      body: 'Sign in with your Parkwise driver account to view Klang Valley car parks, save favourites, set preferences, and plan trips. All crowding estimates are updated from recent app activity.'
    },
    {
      title: '2. Searching for Parking',
      body: 'Use the Find Your Parking search box to search a mall, destination, or city, or tap a quick shortcut. You can also select Use my location when browser GPS permission is allowed.'
    },
    {
      title: '3. Understanding the Map',
      body: 'Explore Nearby Parking shows Google’s live road traffic layer alongside nearby car parks within 1.5 km. Click a marker or list card to open a compact summary popup without leaving the map.'
    },
    {
      title: '4. Understanding Crowding Risk',
      body: 'Estimated Crowding Risk (PDI, 0–100) reflects recent recorded parking-related activity such as searches, views, navigation requests, and active trips. It is not a count of vacant bays or live occupancy.'
    },
    {
      title: '5. Comparing Parking Options',
      body: 'Add up to 3 car parks using Compare, then open Compare Parking Options from the bottom bar. Adjust your intended stay duration to compare estimated costs, rates, crowding risk, distance, ETA, and preference fit.'
    },
    {
      title: '6. Managing Favourites',
      body: 'Tap the bookmark icon or Save to Favourites on any catalog car park to pin it in Your Favourites on the dashboard and in Saved Malls. You can remove favourites at any time.'
    },
    {
      title: '7. Setting Parking Preferences',
      body: 'Use Manage Preferences below the map (or Profile and settings) to save your maximum parking cost, maximum distance, preference for less crowded parking, and usual car park.'
    },
    {
      title: '8. Planning a Trip',
      body: 'Open any car park’s details and select Plan this trip. Start navigation to open Google Maps for turn-by-turn directions, confirm arrival when you reach, or cancel if your plans change.'
    }
  ];
  return (
    <ModalFrame labelledBy={titleId} onClose={onClose}>
      <div className="detail-panel user-guide-panel">
        <button type="button" className="dialog-close" onClick={onClose} aria-label="Close user guide">×</button>
        <p className="overline">USER GUIDE</p>
        <h2 id={titleId}>Parkwise User Guide</h2>
        <p className="settings-lead">Quick reference for every supported driver feature in Parkwise.</p>
        <ol className="user-guide-sections">
          {sections.map((section) => (
            <li key={section.title} className="user-guide-section">
              <h3>{section.title}</h3>
              <p>{section.body}</p>
            </li>
          ))}
        </ol>
        <p className="rate-footnote">Google road traffic and Parkwise Estimated Crowding Risk are separate signals. Parkwise does not display live vacant-bay counts.</p>
      </div>
    </ModalFrame>
  );
}

export function NearbyPlacePopup({
  place,
  matchedMall,
  saved,
  compared,
  alternatives = [],
  alternativesLoading = false,
  onClose,
  onNavigate,
  onToggleSaved,
  onCompare,
  onOpenMall
}: {
  place: {
    name: string;
    address?: string;
    rate?: string | null;
    distanceKm?: number | null;
    etaLabel?: string | null;
    matchedMall?: string | null;
  };
  matchedMall?: Mall | null;
  saved?: boolean;
  compared?: boolean;
  alternatives?: Mall[];
  alternativesLoading?: boolean;
  onClose: () => void;
  onNavigate: () => void;
  onToggleSaved?: (id: number) => void;
  onCompare?: (mall: Mall) => void;
  onOpenMall?: (id: number) => void;
}) {
  const [showAlternatives, setShowAlternatives] = useState(false);

  useEffect(() => {
    setShowAlternatives(false);
  }, [place.name, place.address]);

  const rateText = place.rate || matchedMall?.structuredRate?.summary || matchedMall?.parking_rate || 'Not available';
  const addressText = place.address || matchedMall?.address || 'Address not available';

  return (
    <div className="nearby-popup" role="dialog" aria-label="Nearby parking details">
      <button type="button" className="dialog-close" onClick={onClose} aria-label="Close nearby details">×</button>
      <h3>{place.name}</h3>
      <p className="nearby-popup-address">{addressText}</p>

      <div className="nearby-popup-meta">
        <p><b>Rate:</b> {rateText}</p>
        <p><b>Distance:</b> {place.distanceKm != null ? `Straight-line ${place.distanceKm} km` : 'Not available'}</p>
        <p><b>ETA:</b> {place.etaLabel || 'Not available'}</p>
      </div>

      {matchedMall ? (
        <EstimatedCrowdingBlock compact demand={matchedMall.demand} />
      ) : (
        <p className="nearby-popup-unmatched">
          <b>Estimated Crowding Risk / PDI:</b> Not available — this Google place is not matched to a Parkwise catalog car park.
        </p>
      )}

      <div className="nearby-popup-actions">
        {matchedMall && onToggleSaved ? (
          <button
            type="button"
            className={`secondary-action compact-btn ${saved ? 'active-pill' : ''}`}
            onClick={() => onToggleSaved(matchedMall.id)}
          >
            {saved ? 'Remove Favourite' : 'Save Favourite'}
          </button>
        ) : (
          <button type="button" className="secondary-action compact-btn" disabled title="Only Parkwise catalog car parks can be saved">
            Not in directory
          </button>
        )}

        {matchedMall && onCompare ? (
          <button
            type="button"
            className={`secondary-action compact-btn ${compared ? 'active-pill' : ''}`}
            onClick={() => onCompare(matchedMall)}
          >
            {compared ? 'In Compare' : 'Compare'}
          </button>
        ) : (
          <button type="button" className="secondary-action compact-btn" disabled title="Only Parkwise catalog car parks can be compared">
            Compare N/A
          </button>
        )}

        <button
          type="button"
          className="secondary-action compact-btn"
          aria-expanded={showAlternatives}
          onClick={() => setShowAlternatives((open) => !open)}
        >
          Nearby Alternatives
        </button>

        {matchedMall && onOpenMall && (
          <button
            type="button"
            className="secondary-action compact-btn"
            onClick={() => { onClose(); onOpenMall(matchedMall.id); }}
          >
            View Details
          </button>
        )}
      </div>

      {showAlternatives && (
        <div className="nearby-popup-alts">
          <h4>Nearby Alternatives</h4>
          {alternativesLoading && <p className="rate-footnote">Loading nearby alternatives…</p>}
          {!alternativesLoading && !alternatives.length && (
            <p className="rate-footnote">No nearby catalog alternatives available for this location.</p>
          )}
          {!alternativesLoading && alternatives.length > 0 && (
            <ul>
              {alternatives.slice(0, 3).map((alt) => (
                <li key={alt.id}>
                  <div>
                    <strong>{alt.name}</strong>
                    <small>
                      {alt.distanceKm != null ? `${alt.distanceKm} km · ` : ''}
                      {alt.demand?.label || 'Crowding risk'}
                      {alt.demand?.score != null ? ` (${alt.demand.score}/100)` : ''}
                    </small>
                  </div>
                  {onOpenMall && (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => { onClose(); onOpenMall(alt.id); }}
                    >
                      View Details
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <button type="button" className="navigate-button" onClick={onNavigate}>Navigate</button>
    </div>
  );
}

export function whyRecommendation(mall: Mall) {
  if (mall.reasons?.length) return mall.reasons;
  return ['Ranked from crowding risk, preference and available context'];
}
