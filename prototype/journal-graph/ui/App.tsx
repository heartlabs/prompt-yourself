import { useEffect, useMemo, useState } from 'react';
import { buildIndex, isKnown } from '../src/view/index.ts';
import { crumbLabel } from '../src/view/labels.ts';
import { canGoBack, clear, jump, pick, placeFrom, selectedId, START, walk } from '../src/view/navigation.ts';
import type { Place } from '../src/view/navigation.ts';
import type { Payload } from '../src/view/payload.ts';
import { Details } from './Details.tsx';
import { EdgeDetails } from './EdgeDetails.tsx';
import { Graph } from './Graph.tsx';
import { Search } from './Search.tsx';
import { Stats } from './Stats.tsx';

export default function App() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/data')
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data: Payload) => setPayload(data))
      .catch((cause: Error) => setError(cause.message));
  }, []);

  if (error) {
    return (
      <div className="boot">
        <h1>journal-graph</h1>
        <p className="error">Could not load data: {error}</p>
        <p className="muted">Start the server with `npm run serve -- --data ./out`.</p>
      </div>
    );
  }
  return payload ? <Browser payload={payload} /> : <div className="boot">loading graph…</div>;
}

export function Browser({ payload }: { payload: Payload }) {
  const index = useMemo(() => buildIndex(payload), [payload]);
  const [stored, setPlace] = useState<Place>(() => placeFrom(window.history.state));
  const [hideEvents, setHideEvents] = useState(true);
  const [showEnded, setShowEnded] = useState(true);
  const [view, setView] = useState<'browse' | 'stats'>('browse');

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => setPlace(placeFrom(event.state));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // After a reload the browser may still hold a place in another graph.
  const place = stored.trail.every((id) => isKnown(index, id)) ? stored : START;
  const go = (next: Place) => {
    setPlace(next);
    window.history.pushState(next, '');
  };
  const onWalk = (id: string) => go(walk(place, id));

  const id = selectedId(place);
  const edge = id === null ? undefined : index.edgeById.get(id);
  const node = id === null ? undefined : index.nodes.get(id);
  const { counts } = payload.report;

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-main">
          <div className="brand">
            journal<span>graph</span>
          </div>
          <nav className="tabs">
            <button className={view === 'browse' ? 'active' : ''} onClick={() => setView('browse')}>
              browse
            </button>
            <button className={view === 'stats' ? 'active' : ''} onClick={() => setView('stats')}>
              statistics
            </button>
          </nav>
          <div className="totals">
            <strong>{counts.events}</strong> events · <strong>{counts.entities}</strong> entities ·{' '}
            <strong>{counts.edges - counts.ended_edges}</strong> current edges · {counts.ended_edges} ended ·{' '}
            {payload.entries.length} entries
          </div>
          <div className="toggles">
            <label className="toggle">
              <input type="checkbox" checked={hideEvents} onChange={(event) => setHideEvents(event.target.checked)} />
              hide events
            </label>
            <label className="toggle">
              <input type="checkbox" checked={showEnded} onChange={(event) => setShowEnded(event.target.checked)} />
              show ended
            </label>
          </div>
        </div>

        {view === 'browse' && place.trail.length > 0 ? (
          <nav className="breadcrumbs">
            {place.trail.map((step, position) => (
              <span key={`${step}-${position}`} className="crumb">
                {position > 0 ? <span className="sep">›</span> : null}
                <button
                  className={position === place.trail.length - 1 ? 'current' : ''}
                  onClick={() => go(jump(place, position))}
                >
                  {crumbLabel(index, step)}
                </button>
              </span>
            ))}
            <button className="crumb-clear" onClick={() => go(clear(place))}>
              clear
            </button>
          </nav>
        ) : null}
      </header>

      {view === 'stats' ? (
        <main className="stats-page">
          <Stats index={index} />
        </main>
      ) : (
        <main className="columns">
          <aside className="panel left">
            <Search index={index} selectedId={id} hideEvents={hideEvents} onSelect={(picked) => go(pick(place, picked))} />
          </aside>

          <section className="panel center">
            {id !== null ? (
              <Graph key={id} index={index} selectedId={id} filter={{ hideEvents, showEnded }} onSelect={onWalk} />
            ) : (
              <div className="empty">
                <p>Pick a node to start browsing.</p>
                <p className="muted">Search on the left.</p>
              </div>
            )}
          </section>

          <aside className="panel right">
            {canGoBack(place) ? (
              <button className="back" onClick={() => window.history.back()}>
                ← back
              </button>
            ) : null}
            {edge ? <EdgeDetails edge={edge} index={index} onSelect={onWalk} /> : null}
            {node ? <Details node={node} index={index} showEnded={showEnded} onSelect={onWalk} /> : null}
            {id === null ? (
              <div className="empty small">
                <p className="muted">Details appear here.</p>
              </div>
            ) : null}
          </aside>
        </main>
      )}
    </div>
  );
}
