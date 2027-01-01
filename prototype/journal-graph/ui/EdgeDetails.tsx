import type { EdgeView } from '../src/graph/derive.ts';
import type { EventNode } from '../src/graph/types.ts';
import { historyOf } from '../src/view/history.ts';
import type { GraphIndex } from '../src/view/index.ts';
import { nodeName, STATE_GLYPH, STATE_MEANING, stateLabel } from '../src/view/labels.ts';
import { edgesBetween } from '../src/view/neighbours.ts';
import { EdgeList, EventList, History, Section } from './parts.tsx';
import type { Select } from './parts.tsx';

type Props = { edge: EdgeView; index: GraphIndex; onSelect: Select };

/** Everything about one edge: its state, the events that asserted or ended it, and its history. */
export function EdgeDetails({ edge, index, onSelect }: Props) {
  const eventsOf = (ids: string[]): EventNode[] =>
    ids.flatMap((id) => {
      const node = index.nodes.get(id);
      return node?.kind === 'event' ? [node] : [];
    });
  const others = edgesBetween(index, edge.from, edge.to, { showEnded: true }).filter((other) => other.id !== edge.id);

  return (
    <div className="details">
      <div className="detail-head">
        <span className="badge edge">edge</span>
        <span className="mono muted">{edge.id}</span>
      </div>
      <h2 className={`detail-title state-${edge.displayState}`}>{edge.caption}</h2>

      <div className="edge-entities">
        <button onClick={() => onSelect(edge.from)}>{nodeName(index, edge.from)}</button>
        <span className={`state-${edge.displayState}`}>{edge.bidirectional ? '↔' : '→'}</span>
        <button onClick={() => onSelect(edge.to)}>{nodeName(index, edge.to)}</button>
      </div>

      <p className={`state-chip state-${edge.displayState}`}>
        {STATE_GLYPH[edge.displayState]} {stateLabel(edge)}
      </p>
      <p className="muted small">{STATE_MEANING[edge.displayState]}</p>
      <p className="muted small">
        weight {edge.weight} · recency {edge.recency}
      </p>

      {edge.ended ? (
        <Section title="ended by">
          <EventList events={eventsOf([edge.ended.eventId])} onSelect={onSelect} />
        </Section>
      ) : null}
      <Section title={`events that asserted the edge (${edge.weight})`}>
        <EventList events={eventsOf(edge.assertedBy)} onSelect={onSelect} />
      </Section>
      {others.length > 0 ? (
        <Section title={`other edges between these two (${others.length})`}>
          <EdgeList edges={others} from={edge.from} index={index} onSelect={onSelect} />
        </Section>
      ) : null}
      <Section title="history">
        <History rows={historyOf(index, edge.id)} onSelect={onSelect} />
      </Section>
    </div>
  );
}
