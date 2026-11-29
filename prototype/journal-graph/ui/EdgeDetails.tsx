import { useMemo } from 'react';
import type { GraphIndex } from './App.tsx';
import { STATE_ORDER, displayLabel, isEvent, stateGlyph, stateMeta } from './types.ts';
import type { ChangelogEntry, EdgeNode, EventNode, NodeRecord } from './types.ts';

type Props = {
  edge: EdgeNode;
  index: GraphIndex;
  changelog: ChangelogEntry[];
  onSelect: (id: string) => void;
};

/**
 * Everything about one relation. This is the one place the reader can see the edge's
 * own evidence: the events that asserted it, in order — not every event that happens
 * to touch its two entities.
 */
export function EdgeDetails({ edge, index, changelog, onSelect }: Props) {
  const nameOf = (id: string) => {
    const node = index.nodes.get(id);
    if (!node) return id;
    return isEvent(node) ? `Event · ${node.id}` : node.caption;
  };

  const evidence = useMemo(() => {
    const ids = index.evidenceByEdge.get(edge.id) ?? [];
    return ids
      .map((id) => index.nodes.get(id))
      .filter((node): node is EventNode => Boolean(node && isEvent(node)))
      .sort((a, b) => a.datestamp.localeCompare(b.datestamp) || a.seq - b.seq);
  }, [edge.id, index]);

  const ending = useMemo(() => {
    if (!edge.endedBy) return undefined;
    const node = index.nodes.get(edge.endedBy) as NodeRecord | undefined;
    if (!node) return undefined;
    const date = isEvent(node) ? node.datestamp : undefined;
    return { node, date, entry: date ? index.entryByDate.get(date) : undefined };
  }, [edge.endedBy, index]);

  /** Other claims between the same two entities — where duplicates show up. */
  const siblings = useMemo(
    () =>
      index.edges
        .filter(
          (other) =>
            other.id !== edge.id &&
            other.caption !== 'builds' &&
            (other.from === edge.from || other.from === edge.to) &&
            (other.to === edge.from || other.to === edge.to),
        )
        .sort(
          (a, b) =>
            STATE_ORDER[a.displayState] - STATE_ORDER[b.displayState] || b.weight - a.weight,
        ),
    [edge, index],
  );

  const history = useMemo(
    () =>
      changelog
        .filter((entry) => entry.target.kind === 'edge' && entry.target.id === edge.id)
        .sort((a, b) => b.seq - a.seq),
    [changelog, edge.id],
  );

  const span = (() => {
    const first = evidence[0]?.datestamp;
    const last = evidence.at(-1)?.datestamp;
    if (!first || !last) return undefined;
    const days = Math.round(
      (Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000,
    );
    return { first, last, days };
  })();

  return (
    <div className="details">
      <div className="detail-head">
        <span className="badge edge">relation</span>
      </div>
      <h2 className={`detail-title state-${edge.displayState}`}>
        {stateGlyph(edge.displayState) ? `${stateGlyph(edge.displayState)} ` : ''}
        {edge.caption}
      </h2>

      <div className="edge-endpoints">
        <button onClick={() => onSelect(edge.from)}>{nameOf(edge.from)}</button>
        <span className={`edge-connector state-${edge.displayState}`}>
          {edge.bidirectional ? '↔' : '→'}
        </span>
        <button onClick={() => onSelect(edge.to)}>{nameOf(edge.to)}</button>
      </div>

      <p className={`state-chip state-${edge.displayState}`} title={displayLabel(edge) || 'no expectation declared'}>
        {stateGlyph(edge.displayState)}{' '}
        {stateMeta(edge) || (edge.displayState === 'durable' ? 'durable' : 'no expectation declared')}
      </p>
      <p className="muted small">{stateMeaning(edge)}</p>

      <dl className="facts">
        <dt>evidence</dt>
        <dd>
          {edge.weight} {edge.weight === 1 ? 'event' : 'events'}
          {span ? ` · ${span.first} → ${span.last} (${span.days} days)` : ''}
        </dd>
        <dt>expectation</dt>
        <dd>
          {edge.expectation === 'temporary'
            ? `temporary, until ${edge.expiry}`
            : edge.expectation === 'durable'
              ? 'durable — a change would have been mentioned'
              : 'none declared'}
        </dd>
        {edge.status === 'ended' ? (
          <>
            <dt>ended</dt>
            <dd>{edge.endedOn ?? 'unknown date'}</dd>
          </>
        ) : null}
      </dl>

      {ending ? (
        <Section title="ended by">
          {ending.entry ? (
            <button className="event-row" onClick={() => onSelect(ending.entry!.date)}>
              <span className="event-date">{ending.date}</span>
              <span className="event-text">{isEvent(ending.node) ? ending.node.description : ''}</span>
            </button>
          ) : (
            <p className="muted">{isEvent(ending.node) ? ending.node.description : edge.endedBy}</p>
          )}
        </Section>
      ) : null}

      <Section title={`events that asserted it (${evidence.length})`}>
        {evidence.length === 0 ? (
          <p className="muted">none recorded</p>
        ) : (
          <ul className="event-list">
            {evidence.map((event) => (
              <li key={event.id}>
                <button className="event-row" onClick={() => onSelect(event.id)}>
                  <span className="event-date">{event.datestamp}</span>
                  <span className="event-text">{event.description}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {siblings.length > 0 ? (
        <Section title={`other claims between these two (${siblings.length})`}>
          <ul className="link-list">
            {siblings.map((other) => (
              <li key={other.id}>
                <button onClick={() => onSelect(other.id)}>
                  <span className={`rel state-${other.displayState}`}>→</span>
                  <span className={`caption state-${other.displayState}`}>{other.caption}</span>
                  <span className="rel muted">w{other.weight}</span>
                  <span className={`dot state-${other.displayState}`}>{stateGlyph(other.displayState)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="history">
        <ul className="changelog">
          {history.map((entry) => (
            <li key={entry.seq}>
              <span className="muted">{entry.seq}</span>{' '}
              {entry.op}
              {entry.event_ids.length > 0 ? ` · ${entry.event_ids.join(', ')}` : ''}
              {entry.reason ? ` — ${entry.reason}` : ''}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function stateMeaning(edge: EdgeNode): string {
  switch (edge.displayState) {
    case 'durable':
      return 'A change would have been mentioned in the journal; the silence is expected.';
    case 'temporary':
      return 'Expected to resolve; until the expiry the claim is shown as probably true.';
    case 'expired':
      return 'Past its expiry without an ending: probably not true, and nothing is obliged to act on it.';
    case 'ended':
      return 'Ended by an event: the claim is not true any more.';
    default:
      return 'No expectation declared. Read the context: how often, how recently, and what was said.';
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
