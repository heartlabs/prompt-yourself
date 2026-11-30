import { useEffect, useMemo, useState } from 'react';
import type { EdgeNode, Entry, GraphRecord, NodeRecord, Payload } from './types.ts';
import { isEdge, isEntity, isEvent } from './types.ts';
import { Graph } from './Graph.tsx';
import { Search } from './Search.tsx';
import { Details } from './Details.tsx';
import { EdgeDetails } from './EdgeDetails.tsx';
import { Stats } from './Stats.tsx';
import { foldEdgeStates, viewEdge } from '../src/compile/state.ts';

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
  /** edge id -> event ids that asserted it, in log order (the evidence set). */
  evidenceByEdge: Map<string, string[]>;
};

function buildIndex(payload: Payload | null): GraphIndex {
  const nodes = new Map<string, NodeRecord>();
  const rawEdges: EdgeNode[] = [];
  for (const record of payload?.records ?? []) {
    if (isEdge(record)) rawEdges.push(record);
    else nodes.set(record.id, record);
  }
  // Status, weight, recency and display state are not stored in graph.jsonl: they are
  // folded from the changelog here, the same way the compiler folds them.
  const changelogEntries = payload?.changelog ?? [];
  const datestampOf = (eventId: string) => {
    const node = nodes.get(eventId);
    return node && isEvent(node) ? node.datestamp : undefined;
  };
  const today = [...nodes.values()].reduce(
    (latest, node) => (isEvent(node) && node.datestamp > latest ? node.datestamp : latest),
    '',
  );
  const states = foldEdgeStates(changelogEntries, datestampOf);
  const edges: EdgeNode[] = rawEdges.map((edge) => {
    const view = viewEdge(edge, states.get(edge.id), datestampOf, today);
    return { ...view, retired: view.status === 'ended' };
  });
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

  // The edge's own evidence: every event that asserted it, in the order it was recorded.
  const evidenceByEdge = new Map<string, string[]>();
  const ASSERTS = new Set(['edge.create', 'edge.assert', 'edge.reinforce', 'edge.revive']);
  for (const entry of changelog) {
    if (entry.target.kind !== 'edge' || !ASSERTS.has(entry.op)) continue;
    const list = evidenceByEdge.get(entry.target.id) ?? [];
    for (const id of entry.event_ids) if (!list.includes(id)) list.push(id);
    evidenceByEdge.set(entry.target.id, list);
  }

  const edgeLastSeq = new Map<string, number>();
  for (const edge of edges) {
    edgeLastSeq.set(edge.id, edge.lastEventId ? lastSeq.get(edge.lastEventId) ?? 0 : 0);
  }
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
    evidenceByEdge,
  };
}

type HistoryState = { trail?: string[] };

export default function App() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [showRetired, setShowRetired] = useState(false);
  const [hideEvents, setHideEvents] = useState(true);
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
  const selectedEdge = selectedId ? index.edgeById.get(selectedId) ?? null : null;
  const selected = selectedId && !selectedEdge ? index.nodes.get(selectedId) ?? null : null;

  /** reset=true = a pick in the left navigation; false = walking the graph. */
  const navigate = (id: string, reset = false) => {
    if (!index.nodes.has(id) && !index.edgeById.has(id)) return;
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
                <strong>{counts.edges - counts.ended_edges}</strong> edges
                {counts.ended_edges > 0 ? <span className="muted"> · {counts.ended_edges} ended</span> : null}
                {counts.revived_edges > 0 ? <span className="muted"> · {counts.revived_edges} revived</span> : null}
              </>
            ) : null}
            <span className="muted"> · {index.entries.length} entries</span>
          </div>
          <div className="toggles">
            <label className="toggle">
              <input type="checkbox" checked={hideEvents} onChange={(event) => setHideEvents(event.target.checked)} />
              hide events
            </label>
            <label className="toggle">
              <input type="checkbox" checked={showRetired} onChange={(event) => setShowRetired(event.target.checked)} />
              show ended
            </label>
          </div>
        </div>

        {view === 'browse' && trail.length > 0 ? (
          <nav className="breadcrumbs">
            {trail.map((id, position) => {
              const node = index.nodes.get(id);
              const edge = index.edgeById.get(id);
              const nameOf = (id: string) => {
                const target = index.nodes.get(id);
                if (!target) return id;
                return isEvent(target) ? `Event · ${target.id}` : target.caption;
              };
              const title = edge
                ? `Edge · ${nameOf(edge.from)} —${edge.caption}→ ${nameOf(edge.to)}`
                : node
                  ? isEvent(node)
                    ? `Event · ${node.id}`
                    : node.caption
                  : id;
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
          <Search
            index={index}
            selectedId={selectedId}
            hideEvents={hideEvents}
            onSelect={(id) => navigate(id, true)}
          />
        </aside>

        <section className="panel center">
          {selected || selectedEdge ? (
            <Graph
              index={index}
              selected={selected}
              selectedEdge={selectedEdge}
              showRetired={showRetired}
              hideEvents={hideEvents}
              onSelect={(id) => navigate(id)}
            />
          ) : (
            <div className="empty">
              <p>Pick a node to start browsing.</p>
              <p className="muted">Search on the left.</p>
            </div>
          )}
        </section>

        <aside className="panel right">
          {selected || selectedEdge ? (
            <>
              {trail.length > 1 ? (
                <button className="back" onClick={back}>
                  ← back
                </button>
              ) : null}
              {selectedEdge ? (
                <EdgeDetails
                  edge={selectedEdge}
                  index={index}
                  changelog={payload.changelog ?? []}
                  onSelect={(id) => navigate(id)}
                />
              ) : selected ? (
                <Details
                  node={selected}
                  index={index}
                  changelog={payload.changelog ?? []}
                  showRetired={showRetired}
                  onSelect={(id) => navigate(id)}
                  strategy={payload.strategy}
                />
              ) : null}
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
