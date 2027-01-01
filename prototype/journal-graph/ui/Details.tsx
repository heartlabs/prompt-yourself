import { causedBy, historyOf } from '../src/view/history.ts';
import type { GraphIndex, ViewNode } from '../src/view/index.ts';
import { compareEdges } from '../src/view/neighbours.ts';
import { titleOf } from '../src/view/search.ts';
import { EdgeList, EventList, History, Section } from './parts.tsx';
import type { Select } from './parts.tsx';

/**
 * The right pane knows nothing of the toggle `hide events`: no property carries it, so the pane cannot
 * hide an event.
 *
 * COVERS: ui.md "The right pane always shows events."
 */
type Props = { node: ViewNode; index: GraphIndex; showEnded: boolean; onSelect: Select };

export function Details({ node, index, showEnded, onSelect }: Props) {
  return (
    <div className="details">
      <div className="detail-head">
        <span className={`badge ${node.kind}`}>{node.kind}</span>
        <span className="mono muted">{node.id}</span>
      </div>
      <h2 className="detail-title">{titleOf(node)}</h2>
      <p className="detail-desc">{node.description}</p>
      {node.kind === 'event' ? (
        <AboutEvent id={node.id} date={node.date} index={index} onSelect={onSelect} />
      ) : (
        <AboutEntity id={node.id} index={index} showEnded={showEnded} onSelect={onSelect} />
      )}
    </div>
  );
}

function AboutEntity({ id, index, showEnded, onSelect }: { id: string } & Omit<Props, 'node'>) {
  const edges = (index.edgesOf.get(id) ?? []).filter((edge) => showEnded || !edge.ended).sort(compareEdges);
  const events = index.eventsOf.get(id) ?? [];
  const history = historyOf(index, id);
  return (
    <>
      <Section title={`edges (${edges.length})`}>
        <EdgeList edges={edges} from={id} index={index} onSelect={onSelect} />
      </Section>
      <Section title={`events (${events.length})`}>
        <EventList events={events} onSelect={onSelect} />
      </Section>
      <Section title={`history of the entity and its edges (${history.length})`}>
        <History rows={history} onSelect={onSelect} />
      </Section>
    </>
  );
}

function AboutEvent({ id, date, index, onSelect }: { id: string; date: string } & Pick<Props, 'index' | 'onSelect'>) {
  const entities = index.entitiesOf.get(id) ?? [];
  const caused = causedBy(index, id);
  const entry = index.entryByDate.get(date);
  return (
    <>
      <Section title={`entities (${entities.length})`}>
        {entities.length === 0 ? <p className="muted">none</p> : null}
        <ul className="link-list">
          {entities.map((entity) => (
            <li key={entity.id}>
              <button onClick={() => onSelect(entity.id)}>{entity.caption}</button>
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
          <p className="muted">no stored text for this date</p>
        )}
      </Section>
      <Section title={`changes caused by this event (${caused.length})`}>
        <History rows={caused} onSelect={onSelect} />
      </Section>
    </>
  );
}
