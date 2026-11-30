import { useMemo, useState } from 'react';
import type { GraphIndex } from './App.tsx';
import { nodeLabel } from './App.tsx';
import { isEntity, isEvent } from './types.ts';
import type { NodeRecord } from './types.ts';

type Props = {
  index: GraphIndex;
  selectedId: string | null;
  hideEvents: boolean;
  onSelect: (id: string) => void;
};

type Row = { node: NodeRecord; score: number };

/** Direct matches first; a node reached only through a relation caption comes last. */
const RELATION_SCORE = 3;

export function Search({ index, selectedId, hideEvents, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  const rows = useMemo<Row[]>(() => {
    const trimmed = query.trim().toLowerCase();

    if (!trimmed) {
      if (hideEvents) return [];
      return [...index.nodes.values()]
        .filter(isEvent)
        .sort((a, b) => b.seq - a.seq)
        .slice(0, 25)
        .map((node) => ({ node, score: 0 }));
    }

    const best = new Map<string, Row>();
    for (const node of index.nodes.values()) {
      if (hideEvents && isEvent(node)) continue;
      const caption = (isEvent(node) ? node.datestamp : node.caption).toLowerCase();
      const description = node.description.toLowerCase();
      let score = -1;
      if (caption.startsWith(trimmed)) score = 0;
      else if (caption.includes(trimmed)) score = 1;
      else if (description.includes(trimmed)) score = 2;
      else if (isEvent(node) && node.datestamp.includes(trimmed)) score = 1;
      if (score >= 0) best.set(node.id, { node, score });
    }

    for (const edge of index.edges) {
      if (!edge.caption.toLowerCase().includes(trimmed)) continue;
      for (const id of [edge.from, edge.to]) {
        if (best.has(id)) continue;
        const node = index.nodes.get(id);
        if (!node || !isEntity(node)) continue;
        best.set(id, { node, score: RELATION_SCORE });
      }
    }

    return [...best.values()]
      .sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        const aLabel = nodeLabel(a.node);
        const bLabel = nodeLabel(b.node);
        return aLabel.localeCompare(bLabel);
      })
      .slice(0, 60);
  }, [index, query, hideEvents]);

  const active = Math.min(cursor, Math.max(rows.length - 1, 0));
  const eventsHidden = hideEvents && !query.trim();

  return (
    <div className="search">
      <input
        className="search-input"
        type="search"
        placeholder="Search nodes…"
        autoFocus
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setCursor((value) => Math.min(value + 1, rows.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setCursor((value) => Math.max(value - 1, 0));
          } else if (event.key === 'Enter' && rows[active]) {
            onSelect(rows[active]!.node.id);
          } else if (event.key === 'Escape') {
            setQuery('');
            setCursor(0);
          }
        }}
      />

      {eventsHidden ? null : (
        <div className="result-head">
          {query.trim() ? `${rows.length} matches` : 'newest events'}
        </div>
      )}

      <ul className="results">
        {rows.length === 0 ? (
          <li className="muted pad">{eventsHidden ? 'events are hidden' : 'nothing found'}</li>
        ) : null}
        {rows.map((row, position) => {
          const node = row.node;
          const event = isEvent(node);
          return (
            <li key={node.id}>
              <button
                className={`result ${position === active ? 'active' : ''} ${node.id === selectedId ? 'selected' : ''}`}
                onClick={() => onSelect(node.id)}
                onMouseEnter={() => setCursor(position)}
              >
                <span className={`badge ${event ? 'event' : 'entity'}`}>{event ? 'event' : 'entity'}</span>
                <span className="result-text">
                  <span className="result-title">{event ? node.datestamp : node.caption}</span>
                  <span className="result-sub">{event ? node.description : node.description}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
