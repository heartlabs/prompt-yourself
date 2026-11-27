import { useEffect, useMemo, useState } from 'react';
import type { EdgeNode, Entry, GraphRecord, NodeRecord, Payload } from './types.ts';
import { isEdge, isEntity, isEvent } from './types.ts';
import { Graph } from './Graph.tsx';
import { Search } from './Search.tsx';
import { Details } from './Details.tsx';
import { Stats } from './Stats.tsx';

export type GraphIndex = {
  nodes: Map<string, NodeRecord>;
  edges: EdgeNode[];
  edgeById: Map<string, EdgeNode>;
  incident: Map<string, EdgeNode[]>;
  /** Highest event sequence number that touched a node (or an edge's endpoints). */
  lastSeq: Map<string, number>;
  edgeLastSeq: Map<string, number>;
  entryByDate: Map<string, Entry>;
  entries: Entry[];
};

function buildIndex(payload: Payload | null): GraphIndex {
  const nodes = new Map<string, NodeRecord>();
  const edges: EdgeNode[] = [];
  for (const record of payload?.records ?? []) {
    if (isEdge(record)) edges.push(record);
    else nodes.set(record.id, record);
  }
  const incident = new Map<string, EdgeNode[]>();
  for (const edge of edges) {
    for (const id of [edge.from, edge.to]) {
      if (!nodes.has(id)) continue;
      const list = incident.get(id);
      if (list) list.push(edge);
      else incident.set(id, [edge]);
    }
  }
  const entries = payload?.entries ?? [];
  const changelog = payload?.changelog ?? [];

  const lastSeq = new Map<string, number>();
  for (const node of nodes.values()) {
    if (isEvent(node)) lastSeq.set(node.id, node.seq);
  }
  for (const edge of edges) {
    if (edge.caption !== 'builds') continue;
    const seq = lastSeq.get(edge.from);
    if (seq === undefined) continue;
    lastSeq.set(edge.to, Math.max(lastSeq.get(edge.to) ?? 0, seq));
  }

  const edgeLastSeq = new Map<string, number>();
  for (const edge of edges) {
    edgeLastSeq.set(edge.id, edge.last_event_id ? lastSeq.get(edge.last_event_id) ?? 0 : 0);
  }
  // Older graphs have no last_event_id: fall back to the changelog's event ids.
  for (const entry of changelog) {
    if (entry.target.kind !== 'edge') continue;
    let seq = 0;
    for (const id of entry.event_ids) seq = Math.max(seq, lastSeq.get(id) ?? 0);
    if (seq === 0) continue;
    edgeLastSeq.set(entry.target.id, Math.max(edgeLastSeq.get(entry.target.id) ?? 0, seq));
  }

  return {
    nodes,
    edges,
    edgeById: new Map(edges.map((edge) => [edge.id, edge])),
    incident,
    lastSeq,
    edgeLastSeq,
    entryByDate: new Map(entries.map((entry) => [entry.date, entry])),
    entries,
  };
}

type HistoryState = { trail?: string[] };

export default function App() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [showRetired, setShowRetired] = useState(false);
  const [hideEvents, setHideEvents] = useState(false);
  const [view, setView] = useState<'browse' | 'stats'>('browse');

  useEffect(() => {
    fetch('/api/data')
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data: Payload) => setPayload(data))
      .catch((cause: Error) => setError(cause.message));
  }, []);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as HistoryState | null;
      const next = state?.trail ?? [];
      setTrail(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const index = useMemo(() => buildIndex(payload), [payload]);
  const selectedId = trail.at(-1) ?? null;
  const selected = selectedId ? index.nodes.get(selectedId) ?? null : null;

  /** reset=true = a pick in the left navigation; false = walking the graph. */
  const navigate = (id: string, reset = false) => {
    if (!index.nodes.has(id)) return;
    const next = reset ? [id] : [...trail, id];
    setTrail(next);
    window.history.pushState({ trail: next } satisfies HistoryState, '');
  };

  const back = () => {
    if (trail.length <= 1) {
      setTrail([]);
      return;
    }
    window.history.back();
  };

  const jumpTo = (position: number) => {
    const next = trail.slice(0, position + 1);
    setTrail(next);
    window.history.pushState({ trail: next } satisfies HistoryState, '');
  };

  if (error) {
    return (
      <div className="boot">
        <h1>journal-graph</h1>
        <p className="error">Could not load data: {error}</p>
        <p className="muted">Start the server with `npm run serve -- --data ./out`.</p>
      </div>
    );
  }

  if (!payload) {
    return <div className="boot">loading graph…</div>;
  }

  const counts = payload.report?.counts;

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
            {counts ? (
              <>
                <strong>{counts.events}</strong> events · <strong>{counts.entities}</strong> entities ·{' '}
                <strong>{counts.edges - counts.retired_edges}</strong> edges
                {counts.retired_edges > 0 ? <span className="muted"> · {counts.retired_edges} retired</span> : null}
              </>
            ) : null}
            <span className="muted"> · {index.entries.length} entries</span>
          </div>
          <div className="toggles">
            <label className="toggle">
              <input type="checkbox" checked={hideEvents} onChange={(event) => setHideEvents(event.target.checked)} />
              hide events in graph
            </label>
            <label className="toggle">
              <input type="checkbox" checked={showRetired} onChange={(event) => setShowRetired(event.target.checked)} />
              show retired
            </label>
          </div>
        </div>

        {view === 'browse' && trail.length > 0 ? (
          <nav className="breadcrumbs">
            {trail.map((id, position) => {
              const node = index.nodes.get(id);
              const title = node ? (isEvent(node) ? `Event · ${node.id}` : node.caption) : id;
              return (
                <span key={`${id}-${position}`} className="crumb">
                  {position > 0 ? <span className="sep">›</span> : null}
                  <button className={position === trail.length - 1 ? 'current' : ''} onClick={() => jumpTo(position)}>
                    {title}
                  </button>
                </span>
              );
            })}
            <button
              className="crumb-clear"
              onClick={() => {
                setTrail([]);
                window.history.pushState({ trail: [] } satisfies HistoryState, '');
              }}
            >
              clear
            </button>
          </nav>
        ) : null}
      </header>

      {view === 'stats' ? (
        <main className="stats-page">
          <Stats
            index={index}
            changelog={payload.changelog ?? []}
            entries={index.entries}
            report={payload.report ?? null}
          />
        </main>
      ) : (
      <main className="columns">
        <aside className="panel left">
          <Search index={index} selectedId={selectedId} onSelect={(id) => navigate(id, true)} />
        </aside>

        <section className="panel center">
          {selected ? (
            <Graph
              index={index}
              selected={selected}
              showRetired={showRetired}
              hideEvents={hideEvents}
              onSelect={(id) => navigate(id)}
            />
          ) : (
            <div className="empty">
              <p>Pick a node to start browsing.</p>
              <p className="muted">Search on the left, or start with the newest events.</p>
            </div>
          )}
        </section>

        <aside className="panel right">
          {selected ? (
            <>
              {trail.length > 1 ? (
                <button className="back" onClick={back}>
                  ← back
                </button>
              ) : null}
              <Details
                node={selected}
                index={index}
                changelog={payload.changelog ?? []}
                showRetired={showRetired}
                onSelect={(id) => navigate(id)}
                strategy={payload.strategy}
              />
            </>
          ) : (
            <div className="empty small">
              <p className="muted">Details appear here.</p>
            </div>
          )}
        </aside>
      </main>
      )}
    </div>
  );
}

export function nodeLabel(node: NodeRecord): string {
  return isEvent(node) ? node.description : node.caption;
}

export function nodeSubtitle(node: NodeRecord): string {
  if (isEvent(node)) return node.datestamp;
  return isEntity(node) ? 'entity' : '';
}
