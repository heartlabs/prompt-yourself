import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DISPLAY_STATES } from '../src/graph/derive.ts';
import type { EdgeView } from '../src/graph/derive.ts';
import type { GraphIndex } from '../src/view/index.ts';
import { edgeName, nodeName, STATE_GLYPH, STATE_MEANING, stateLabel } from '../src/view/labels.ts';
import {
  captionCounts,
  coOccurring,
  endedEdges,
  eventsPerMonth,
  EXPIRED_EDGES,
  mentionedAndConnected,
  queryEdges,
  refusalCounts,
  revivals,
  severalEdges,
  stateCounts,
  totals,
} from '../src/view/statistics.ts';
import type { EdgeOrder, EdgeQuery } from '../src/view/statistics.ts';
import { StateMark } from './parts.tsx';

export function Stats({ index }: { index: GraphIndex }) {
  const name = (id: string) => nodeName(index, id);
  const months = eventsPerMonth(index);
  const busiest = Math.max(1, ...months.map(([, count]) => count));

  return (
    <div className="stats">
      <div className="stat-cards">
        {totals(index).map(([label, value]) => (
          <div key={label} className="stat-card">
            <span className="stat-value">{value}</span>
            <span className="stat-label">{label}</span>
          </div>
        ))}
      </div>

      <StatSection title="display states" hint="How the edges between entities are distributed.">
        <Table
          head={['state', '#edges', '#share', 'meaning']}
          rows={stateCounts(index).map(({ state, count, share }) => [
            <span className={`state-${state}`}>
              {STATE_GLYPH[state]} {state}
            </span>,
            count,
            share,
            <span className="muted">{STATE_MEANING[state]}</span>,
          ])}
        />
      </StatSection>

      <StatSection title="edges by display state" hint="Expired edges first of all: their date has passed, but no event ended them.">
        <EdgeTable index={index} />
      </StatSection>

      <StatSection title="entities connected by several edges" hint="Every edge between the two counts, in both directions.">
        <Table
          head={['entities', '#edges', 'captions', '#recency']}
          rows={severalEdges(index).map(({ a, b, edges, recency }) => [
            `${name(a)} · ${name(b)}`,
            edges.length,
            <span className="captions">
              {edges.map((edge) => (
                <span key={edge.id} className={`caption-chip state-${edge.displayState}`} title={stateLabel(edge)}>
                  {edge.bidirectional ? '↔' : edge.from === a ? '→' : '←'} {edge.caption}
                </span>
              ))}
            </span>,
            recency,
          ])}
        />
      </StatSection>

      <StatSection
        title="entities that co-occur without being connected"
        hint="At least three events touched both, and no edge connects them."
      >
        <Table
          head={['entities', '#shared events']}
          rows={coOccurring(index).map(({ a, b, events }) => [`${name(a)} · ${name(b)}`, events])}
        />
      </StatSection>

      <StatSection
        title="most mentioned vs most connected"
        hint="A large gap means that the journal mentions something constantly, but the graph has little to say about it."
      >
        <Table
          head={['entity', '#events', '#current edges', 'description']}
          rows={mentionedAndConnected(index).map(({ entity, events, edges }) => [
            entity.caption,
            events,
            edges,
            <span className="muted">{entity.description}</span>,
          ])}
        />
      </StatSection>

      <div className="stat-split">
        <StatSection title="ended edges" hint="Edges that ended and were not revived.">
          <Table
            head={['edge', '#ended']}
            rows={endedEdges(index).map((edge) => [edgeName(index, edge), edge.ended!.date])}
          />
        </StatSection>
        <StatSection title="revived edges" hint="Edges that ended and came back.">
          <Table
            head={['edge', '#weight', '#ended', '#revived']}
            rows={revivals(index).map(({ edge, ended, revived }) => [edgeName(index, edge), edge.weight, ended.date, revived.date])}
          />
        </StatSection>
      </div>

      <div className="stat-split">
        <StatSection title="captions of edges" hint="How many edges share a caption.">
          <Table
            head={['caption', '#edges', '#share']}
            rows={captionCounts(index).map(({ caption, count, share }) => [caption, count, share])}
          />
        </StatSection>
        <StatSection title="refusals" hint="What the compiler refused during the compilation, by code.">
          <Table head={['code', '#count']} rows={refusalCounts(index)} />
          <Table
            head={['entry', '#events', '#further rounds']}
            rows={index.report.entries.map((entry) => [entry.date, entry.events, entry.further_rounds])}
          />
        </StatSection>
      </div>

      <StatSection title="events per month" hint="Density of the journal itself.">
        <div className="bars">
          {months.map(([month, count]) => (
            <div key={month} className="bar-row">
              <span className="bar-label">{month}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${(count / busiest) * 100}%` }} />
              </span>
              <span className="bar-value">{count}</span>
            </div>
          ))}
        </div>
      </StatSection>
    </div>
  );
}

/** Edges to filter by display state and text, and to order. Starts with the expired ones. */
function EdgeTable({ index }: { index: GraphIndex }) {
  const [query, setQuery] = useState<EdgeQuery>(EXPIRED_EDGES);
  const edges = useMemo<EdgeView[]>(() => queryEdges(index, query), [index, query]);
  const change = (part: Partial<EdgeQuery>) => setQuery({ ...query, ...part });

  return (
    <>
      <div className="filters">
        <label>
          state{' '}
          <select value={query.state} onChange={(event) => change({ state: event.target.value as EdgeQuery['state'] })}>
            {[...DISPLAY_STATES, 'all' as const].map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </label>
        <label>
          order by{' '}
          <select value={query.order} onChange={(event) => change({ order: event.target.value as EdgeOrder })}>
            <option value="date">date of the state</option>
            <option value="weight">weight</option>
            <option value="recency">recency</option>
          </select>
        </label>
        <input
          type="search"
          placeholder="Filter by caption…"
          value={query.text}
          onChange={(event) => change({ text: event.target.value })}
        />
        <span className="muted">{edges.length} edges</span>
      </div>
      <Table
        head={['edge', 'display state', '#weight', '#recency']}
        rows={edges.map((edge) => [
          edgeName(index, edge),
          <span className={`state-${edge.displayState}`}>
            <StateMark state={edge.displayState} /> {stateLabel(edge)}
          </span>,
          edge.weight,
          edge.recency,
        ])}
      />
    </>
  );
}

/** A column whose title starts with "#" holds numbers or dates and is aligned to the right. */
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  const classOf = (column: number) => (head[column]!.startsWith('#') ? 'num' : undefined);
  return (
    <table className="stat-table">
      <thead>
        <tr>
          {head.map((title, column) => (
            <th key={title} className={classOf(column)}>
              {title.replace(/^#/, '')}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, row) => (
          <tr key={row}>
            {cells.map((cell, column) => (
              <td key={column} className={classOf(column)}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
        {rows.length === 0 ? (
          <tr>
            <td colSpan={head.length} className="muted">
              none
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}

function StatSection({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="stat-section">
      <h2>{title}</h2>
      <p className="stat-hint">{hint}</p>
      {children}
    </section>
  );
}
