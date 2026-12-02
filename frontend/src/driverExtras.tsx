import React, { useEffect, useId, useRef } from 'react';
import type { CompareItem, Mall, StructuredRate, VisitingTime } from './types';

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
  moreLabel = 'See more',
  lessLabel = 'Show less'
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

export function CompareTray({
  ids,
  names,
  onOpen,
  onClear,
  onRemove
}: {
  ids: number[];
  names: Record<number, string>;
  onOpen: () => void;
  onClear: () => void;
  onRemove: (id: number) => void;
}) {
  if (!ids.length) return null;
  return (
    <div className="compare-tray" role="region" aria-label="Comparison shortlist">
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
        <button type="button" className="text-link" onClick={onClear}>Clear</button>
      </div>
    </div>
  );
}

export function CompareModal({
  items,
  loading,
  error,
  durationMinutes,
  onDurationChange,
  onRemove,
  onClose
}: {
  items: CompareItem[];
  loading: boolean;
  error: string;
  durationMinutes: number;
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
        <button className="dialog-close" onClick={onClose} aria-label="Close comparison">×</button>
        <p className="overline">COMPARE</p>
        <h2 id="compare-title">Side-by-side car parks</h2>
        <p className="settings-lead">Crowding risk is a behaviour estimate, not vacant-bay count. Missing values stay “Not available”.</p>
        <div className="compare-duration" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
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
        {loading && <p className="empty-state">Loading comparison…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {!loading && !error && (
          <div className="compare-grid">
            {items.map((item) => (
              <article key={item.id} className="compare-column">
                <h3>{item.name}</h3>
                <p>{item.address}, {item.city}</p>
                <p><b>Crowding risk:</b> {item.crowdingLabel || 'Not available'}{item.crowdingScore != null ? ` (${item.crowdingScore}/100)` : ''}</p>
                <p>
                  <b>Estimated cost ({Math.round(durationMinutes / 60)}h):</b>{' '}
                  {item.estimatedCost?.available
                    ? `${item.estimatedCost.formatted} (${item.estimatedCost.basis})`
                    : 'Not available'}
                </p>
                {item.estimatedCost?.available && (
                  <p className="rate-footnote">
                    {item.estimatedCost.verified ? 'Verified rate' : 'Unverified rate'} — {item.estimatedCost.disclaimer}
                  </p>
                )}
                {item.estimatedCost && !item.estimatedCost.available && item.estimatedCost.reason && (
                  <p className="rate-footnote">{item.estimatedCost.reason}</p>
                )}
                <p><b>Rate:</b> {item.structuredRate?.summary || item.parking_rate || 'Not available'}</p>
                <p className="rate-footnote">{item.structuredRate?.freshnessLabel || 'Rate source not available'}</p>
                <p><b>Hours:</b> {item.opening_hours || 'Not available'}</p>
                <p><b>Distance:</b> {item.distanceKm != null ? `Straight-line ${item.distanceKm} km` : 'Not available'}</p>
                <p><b>ETA:</b> {item.route?.etaLabel || item.route?.message || 'Not available'}</p>
                <p><b>Best time:</b> {item.visitingTime?.label || 'Not available'}</p>
                {onRemove && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => onRemove(item.id)}
                    aria-label={`Remove ${item.name} from comparison`}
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
  return (
    <ModalFrame labelledBy={titleId} onClose={onClose}>
      <div className="detail-panel user-guide-panel">
        <button className="dialog-close" onClick={onClose} aria-label="Close user guide">×</button>
        <p className="overline">USER GUIDE</p>
        <h2 id={titleId}>How to use Parkwise</h2>
        <ol className="user-guide-list">
          <li><b>Search for a destination</b> — enter a mall or place name.</li>
          <li><b>Explore nearby parking</b> — use the map and “Use my location” when you allow GPS.</li>
          <li><b>Understand crowding risk / PDI</b> — this estimates demand from recent app activity; it does not count empty bays.</li>
          <li><b>Compare car parks</b> — add up to 3 lots and open Compare.</li>
          <li><b>Save favourites</b> — bookmark lots you revisit often.</li>
          <li><b>Review For You</b> — personalised suggestions from preferences, behaviour and context.</li>
          <li><b>Check rates and suggested visiting time</b> — rates show source freshness; times are historical estimates.</li>
          <li><b>Plan a trip and navigate</b> — plan in Parkwise, then open Google Maps for turn-by-turn directions.</li>
          <li><b>Read events and alerts</b> — short notices about possible tighter parking.</li>
        </ol>
        <p className="rate-footnote">Google road traffic and Parkwise crowding risk are separate signals.</p>
      </div>
    </ModalFrame>
  );
}

export function NearbyPlacePopup({
  place,
  onClose,
  onNavigate
}: {
  place: {
    name: string;
    address?: string;
    rate?: string | null;
    distanceKm?: number | null;
    etaLabel?: string | null;
    matchedMall?: string | null;
  };
  onClose: () => void;
  onNavigate: () => void;
}) {
  return (
    <div className="nearby-popup" role="dialog" aria-label="Nearby parking details">
      <button type="button" className="dialog-close" onClick={onClose} aria-label="Close nearby details">×</button>
      <h3>{place.name}</h3>
      {place.address && <p>{place.address}</p>}
      <p><b>Rate:</b> {place.rate || 'Not available'}</p>
      <p><b>Crowding risk / PDI:</b> {place.matchedMall ? 'Available for matched Parkwise lots in catalogue details' : 'Not available for unmatched Google places'}</p>
      <p><b>Distance:</b> {place.distanceKm != null ? `Straight-line ${place.distanceKm} km` : 'Not available'}</p>
      <p><b>ETA:</b> {place.etaLabel || 'Not available'}</p>
      <button type="button" className="navigate-button" onClick={onNavigate}>Navigate</button>
    </div>
  );
}

export function whyRecommendation(mall: Mall) {
  if (mall.reasons?.length) return mall.reasons;
  return ['Ranked from crowding risk, preference and available context'];
}
