import { useMemo, useState } from 'react';
import type { GraphIndex } from '../src/view/index.ts';
import { search, titleOf } from '../src/view/search.ts';
import type { Select } from './parts.tsx';

type Props = {
  index: GraphIndex;
  selectedId: string | null;
  hideEvents: boolean;
  onSelect: Select;
  initialQuery?: string;
};

export function Search({ index, selectedId, hideEvents, onSelect, initialQuery = '' }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [cursor, setCursor] = useState(0);
  const { nodes, message } = useMemo(() => search(index, query, hideEvents), [index, query, hideEvents]);
  const active = Math.min(cursor, Math.max(nodes.length - 1, 0));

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
            setCursor(Math.min(active + 1, nodes.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setCursor(Math.max(active - 1, 0));
          } else if (event.key === 'Enter' && nodes[active]) {
            onSelect(nodes[active].id);
          } else if (event.key === 'Escape') {
            setQuery('');
            setCursor(0);
          }
        }}
      />

      <div className="result-head">{message}</div>

      <ul className="results">
        {nodes.map((node, position) => (
          <li key={node.id}>
            <button
              className={`result ${position === active ? 'active' : ''} ${node.id === selectedId ? 'selected' : ''}`}
              onClick={() => onSelect(node.id)}
              onMouseEnter={() => setCursor(position)}
            >
              <span className={`badge ${node.kind}`}>{node.kind}</span>
              <span className="result-text">
                <span className="result-title">{titleOf(node)}</span>
                <span className="result-sub">{node.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
