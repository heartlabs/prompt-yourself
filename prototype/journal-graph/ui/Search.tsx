import { useMemo, useState } from 'react';
import type { GraphIndex } from './App.tsx';
import { nodeLabel } from './App.tsx';
import { isEvent } from './types.ts';
import type { NodeRecord } from './types.ts';

type Props = {
  index: GraphIndex;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

type Row = { node: NodeRecord; score: number };

export function Search({ index, selectedId, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  const rows = useMemo<Row[]>(() => {
    const all = [...index.nodes.values()];
    const trimmed = query.trim().toLowerCase();

    if (!trimmed) {
      return all
        .filter(isEvent)
        .sort((a, b) => b.seq - a.seq)
        .slice(0, 25)
        .map((node) => ({ node, score: 0 }));
    }

    const scored: Row[] = [];
    for (const node of all) {
      const caption = (isEvent(node) ? node.datestamp : node.caption).toLowerCase();
      const description = node.description.toLowerCase();
      let score = -1;
      if (caption.startsWith(trimmed)) score = 0;
      else if (caption.includes(trimmed)) score = 1;
      else if (description.includes(trimmed)) score = 2;
      else if (isEvent(node) && node.datestamp.includes(trimmed)) score = 1;
      if (score >= 0) scored.push({ node, score });
    }
    scored.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      const aLabel = nodeLabel(a.node);
      const bLabel = nodeLabel(b.node);
      return aLabel.localeCompare(bLabel);
    });
    return scored.slice(0, 60);
  }, [index, query]);

  const active = Math.min(cursor, Math.max(rows.length - 1, 0));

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

      <div className="result-head">
        {query.trim() ? `${rows.length} matches` : 'newest events'}
      </div>

      <ul className="results">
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
        {rows.length === 0 ? <li className="muted pad">nothing found</li> : null}
      </ul>
    </div>
  );
}
