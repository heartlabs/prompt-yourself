import { useMemo } from 'react';
import type { GraphIndex } from './App.tsx';
import { STATE_ORDER, isEvent, stateGlyph } from './types.ts';
import type { ChangelogEntry, EdgeNode, EntityNode, EventNode, NodeRecord } from './types.ts';

type Props = {
  node: NodeRecord;
  index: GraphIndex;
  changelog: ChangelogEntry[];
  showRetired: boolean;
  strategy: string;
  onSelect: (id: string) => void;
};

type EdgeWith<T> = { edge: EdgeNode; other: T };



export function Details({ node, index, changelog, showRetired, onSelect }: Props) {
  const incident = useMemo(
    () => (index.incident.get(node.id) ?? []).filter((edge) => showRetired || !edge.retired),
    [index, node.id, showRetired],
  );

  // History includes mutations of the node itself *and* of any edge touching it,
  // so both endpoints of a relationship see it being created/asserted/ended/revived.
  const history = useMemo(
    () =>
      changelog.filter((entry) => {
        if (entry.target.id === node.id) return true;
        if (entry.target.kind !== 'edge') return false;
        const edge = index.edgeById.get(entry.target.id);
        return Boolean(edge && (edge.from === node.id || edge.to === node.id));
      }).sort((a, b) => b.seq - a.seq),
    [changelog, index, node.id],
  );

  const caused = useMemo(
    () => (isEvent(node) ? changelog.filter((entry) => entry.event_ids.includes(node.id)) : []),
    [changelog, node],
  );

  const event = isEvent(node) ? node : null;
  const entity = !isEvent(node) ? node : null;
  const entry = event ? index.entryByDate.get(event.datestamp) : undefined;

  const linkedEntities = useMemo(() => {
    if (!event) return [];
    const out: EdgeWith<EntityNode>[] = [];
    for (const edge of incident) {
      const other = index.nodes.get(edge.from === event.id ? edge.to : edge.from);
      if (other && !isEvent(other)) out.push({ edge, other });
    }
    return out;
  }, [incident, index, event]);

  const linkedEvents = useMemo(() => {
    if (!entity) return [];
    const out: EdgeWith<EventNode>[] = [];
    for (const edge of incident) {
      const otherId = edge.from === entity.id ? edge.to : edge.from;
      const other = index.nodes.get(otherId);
      if (other && isEvent(other)) out.push({ edge, other });
    }
    return out.sort((a, b) => b.other.seq - a.other.seq);
  }, [incident, index, entity]);

  const relations = useMemo(() => {
    if (!entity) return [];
    const out: EdgeWith<EntityNode>[] = [];
    for (const edge of incident) {
      const otherId = edge.from === entity.id ? edge.to : edge.from;
      const other = index.nodes.get(otherId);
      if (other && !isEvent(other)) out.push({ edge, other });
    }
    // Trust first (durable, temporary, past expiry, ended, unmarked), then weight.
    return out.sort(
      (a, b) =>
        STATE_ORDER[a.edge.displayState] - STATE_ORDER[b.edge.displayState] ||
        b.edge.weight - a.edge.weight,
    );
  }, [incident, index, entity]);

  return (
    <div className="details">
      <div className="detail-head">
        <span className={`badge ${event ? 'event' : 'entity'}`}>{event ? 'event' : 'entity'}</span>
        <span className="mono muted">{node.id}</span>
      </div>

      <h2 className="detail-title">{event ? event.datestamp : entity?.caption}</h2>

      {event ? (
        <>
          <p className="detail-desc">{event.description}</p>

          <Section title={`entities (${linkedEntities.length})`}>
            {linkedEntities.length === 0 ? <p className="muted">none</p> : null}
            <ul className="link-list">
              {linkedEntities.map(({ edge, other }) => (
                <li key={edge.id}>
                  <button onClick={() => onSelect(other.id)}>
                    <span>{other.caption}</span>
                    <span className="rel">{edge.caption}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="journal entry">
            {entry ? (
              <details className="entry-block" open>
                <summary>{entry.path}</summary>
                <pre className="entry-text">{entry.content}</pre>
              </details>
            ) : (
              <p className="muted">no stored entry text for this date</p>
            )}
          </Section>
        </>
      ) : (
        <>
          <p className="detail-desc">{entity?.description || <span className="muted">no description</span>}</p>

          <Section title={`relations (${relations.length})`}>
            {relations.length === 0 ? <p className="muted">none</p> : null}
            <ul className="link-list">
              {relations.map(({ edge, other }) => {
                const outgoing = edge.from === entity?.id;
                const lastEvent = edge.lastEventId ? index.nodes.get(edge.lastEventId) : undefined;
                const last = lastEvent && isEvent(lastEvent) ? lastEvent.datestamp : '';
                return (
                  <li key={edge.id}>
                    <button onClick={() => onSelect(edge.id)} title="open the edge view">
                      <span className={`rel state-${edge.displayState}`}>{outgoing ? '→' : '←'}</span>
                      <span className={`caption state-${edge.displayState}`}>{edge.caption}</span>
                      <span className="muted">{other.caption}</span>
                      <span className="rel muted">
                        w{edge.weight ?? 0}
                        {last ? ` · ${last}` : ''}
                      </span>
                      {edge.bidirectional ? <span className="rel muted">⇄</span> : null}
                      <span className={`dot state-${edge.displayState}`}>{stateGlyph(edge.displayState)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Section>
          <Section title={`events (${linkedEvents.length})`}>
            {linkedEvents.length === 0 ? <p className="muted">none</p> : null}
            <ul className="link-list">
              {linkedEvents.map(({ edge, other }) => (
                <li key={edge.id}>
                  <button onClick={() => onSelect(other.id)}>
                    <span className="when">{other.datestamp}</span>
                    <span className="event-snippet">{other.description}</span>
                    <span className="rel">{edge.caption}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>

        </>
      )}

      {caused.length > 0 ? (
        <Section title={`changes caused by this event (${caused.length})`}>
          <ChangeLog entries={caused} index={index} onSelect={onSelect} />
        </Section>
      ) : null}

      {history.length > 0 ? (
        <Section title={`history (${history.length})`}>
          <ChangeLog entries={history} index={index} onSelect={onSelect} />
        </Section>
      ) : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <h3>{title}</h3>
      {children}
    </>
  );
}

function ChangeLog({
  entries,
  index,
  onSelect,
}: {
  entries: ChangelogEntry[];
  index: GraphIndex;
  onSelect: (id: string) => void;
}) {
  return (
    <ul className="changelog">
      {entries.map((entry) => (
        <li key={entry.seq}>
          <span className="op">{entry.op}</span>
          <span className="change">{describe(entry, index)}</span>
          {entry.reason ? <span className="reason">{entry.reason}</span> : null}
          <span className="chips">
            {entry.event_ids.map((id) => (
              <button key={id} className="chip" onClick={() => index.nodes.get(id) && onSelect(id)} title={id}>
                {shortEvent(id)}
              </button>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

function shortEvent(id: string): string {
  const match = /^ev_(\d{4}-\d{2}-\d{2})_(\d+)$/.exec(id);
  return match ? `${match[1]!.slice(5)}#${match[2]}` : id.slice(0, 10);
}

/** Kept as a named helper because changelog values can be anything; no abbreviation. */
function clip(value: unknown, _max = 90): string {
  return String(value ?? '');
}

function describe(entry: ChangelogEntry, index: GraphIndex): string {
  const before = entry.before ?? {};
  const after = entry.after ?? {};
  const name = (id: unknown) => {
    const node = typeof id === 'string' ? index.nodes.get(id) : undefined;
    return node && !isEvent(node) ? node.caption : typeof id === 'string' ? id : '?';
  };

  switch (entry.op) {
    case 'entity.create':
      return `created "${clip(after.caption, 40)}"`;
    case 'entity.update_caption':
      return `caption "${clip(before.caption, 30)}" → "${clip(after.caption, 30)}"`;
    case 'entity.update_description':
      return `"${clip(before.description, 40)}" → "${clip(after.description, 40)}"`;
    case 'edge.create':
      return `${name(after.from)} --${clip(after.caption, 24)}--> ${name(after.to)}`;
    case 'edge.assert':
    case 'edge.reinforce': {
      const edge = index.edgeById.get(entry.target.id);
      return edge
        ? `asserted ${name(edge.from)} --${clip(edge.caption, 30)}--> ${name(edge.to)}`
        : `asserted edge ${entry.target.id}`;
    }
    case 'edge.expectation': {
      const edge = index.edgeById.get(entry.target.id);
      const marker = (value: unknown) => (value ? String(value) : 'no expectation');
      return `${edge ? name(edge.from) + ' --' + clip(edge.caption, 24) + '--> ' + name(edge.to) : entry.target.id}: ` +
        `${marker(before.expectation)} → ${marker(after.expectation)}` +
        (after.expiry ? ` until ${String(after.expiry)}` : '');
    }
    case 'edge.retire':
    case 'edge.end': {
      const edge = index.edgeById.get(entry.target.id);
      return edge
        ? `ended ${name(edge.from)} --${clip(edge.caption, 30)}--> ${name(edge.to)}`
        : `ended edge ${entry.target.id}`;
    }
    case 'edge.revive': {
      const edge = index.edgeById.get(entry.target.id);
      return edge
        ? `revived ${name(edge.from)} --${clip(edge.caption, 30)}--> ${name(edge.to)}`
        : `revived edge ${entry.target.id}`;
    }
    case 'event.create':
      return 'event recorded';
    default:
      return JSON.stringify(after);
  }
}
