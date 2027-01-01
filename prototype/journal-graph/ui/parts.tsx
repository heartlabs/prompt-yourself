/** Pieces that several panes share. */

import type { ReactNode } from 'react';
import type { DisplayState, EdgeView } from '../src/graph/derive.ts';
import type { EventNode } from '../src/graph/types.ts';
import type { HistoryRow } from '../src/view/history.ts';
import { otherEnd } from '../src/view/index.ts';
import type { GraphIndex } from '../src/view/index.ts';
import { nodeName, STATE_GLYPH, stateLabel } from '../src/view/labels.ts';

export type Select = (id: string) => void;

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export function StateMark({ state }: { state: DisplayState }) {
  return (
    <span className={`dot state-${state}`} title={state}>
      {STATE_GLYPH[state]}
    </span>
  );
}

/** The edges of an entity, each with its display state, weight and recency. */
export function EdgeList({ edges, from, index, onSelect }: { edges: EdgeView[]; from: string; index: GraphIndex; onSelect: Select }) {
  if (edges.length === 0) return <p className="muted">none</p>;
  return (
    <ul className="link-list">
      {edges.map((edge) => (
        <li key={edge.id}>
          <button onClick={() => onSelect(edge.id)} title="open the edge">
            <StateMark state={edge.displayState} />
            <span className={`state-${edge.displayState}`}>
              {edge.bidirectional ? '↔' : edge.from === from ? '→' : '←'}
            </span>
            <span className={`caption state-${edge.displayState}`}>{edge.caption}</span>
            <span className="muted">{nodeName(index, otherEnd(edge, from))}</span>
            <span className="meta">
              {stateLabel(edge)} · w{edge.weight} · {edge.recency}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Events, cut to three lines. A click opens the event with its full text. */
export function EventList({ events, onSelect }: { events: EventNode[]; onSelect: Select }) {
  if (events.length === 0) return <p className="muted">none</p>;
  return (
    <ul className="link-list">
      {events.map((event) => (
        <li key={event.id}>
          <button className="event-row" onClick={() => onSelect(event.id)} title="open the event">
            <span className="when">{event.date}</span>
            <span className="event-snippet">{event.description}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function History({ rows, onSelect }: { rows: HistoryRow[]; onSelect: Select }) {
  return (
    <ul className="history">
      {rows.map((row) => (
        <li key={row.seq}>
          <span className="muted">{row.date}</span> <span className="action">{row.action}</span>{' '}
          <span className="subject">{row.subject}</span>
          {row.details.map((detail) => (
            <span key={detail} className="detail">
              {detail}
            </span>
          ))}
          <span className="chips">
            {row.eventIds.map((id) => (
              <button key={id} className="chip" onClick={() => onSelect(id)} title={`open the event ${id}`}>
                {id.replace(/^ev_\d{4}-/, '').replace('_', ' #')}
              </button>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
