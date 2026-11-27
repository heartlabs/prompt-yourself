import { useMemo } from 'react';
import type { GraphIndex } from './App.tsx';
import { isEntity, isEvent } from './types.ts';
import type { ChangelogEntry, DayReport, EdgeNode, Entry, EntityNode, Payload, Refusal } from './types.ts';

type Props = {
  index: GraphIndex;
  changelog: ChangelogEntry[];
  entries: Entry[];
  report: Payload['report'];
};

type Pair = { key: string; a: string; b: string };

const pairKey = (a: string, b: string): string => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

export function Stats({ index, changelog, entries, report }: Props) {
  const data = useMemo(() => computeStats(index, changelog, entries), [index, changelog, entries]);
  const refusals = useMemo(() => summarizeRefusals(report), [report]);

  return (
    <div className="stats">
      <div className="stat-cards">
        <Card label="events" value={data.counts.events} />
        <Card label="entities" value={data.counts.entities} />
        <Card label="edges" value={`${data.counts.edges} (${data.counts.retired} retired)`} />
        <Card label="entity relations" value={data.counts.relations} />
        <Card label="events without builds" value={data.counts.orphanEvents} />
        <Card label="entities never mentioned" value={data.counts.orphanEntities} />
        <Card label="refusals" value={refusals.total} />
        <Card label="repair rounds" value={refusals.rounds} />
      </div>

      <Section
        title="nodes connected by more than one edge"
        hint="Same pair, both directions, all captions. Explains why two people can feel present in the journal yet look barely connected."
      >
        <table className="stat-table">
          <thead>
            <tr>
              <th>pair</th>
              <th className="num">edges</th>
              <th>captions</th>
              <th className="num">last touched</th>
            </tr>
          </thead>
          <tbody>
            {data.multiPairs.map((row) => (
              <tr key={row.key}>
                <td>
                  {row.a}
                  <span className="muted"> ↔ </span>
                  {row.b}
                </td>
                <td className="num">
                  {row.active}
                  {row.retired > 0 ? <span className="muted"> +{row.retired}r</span> : null}
                </td>
                <td className="captions">
                  {row.captions.map((caption, position) => (
                    <span key={position} className={`caption-chip ${caption.retired ? 'retired' : ''}`}>
                      {caption.arrow} {caption.caption}
                    </span>
                  ))}
                </td>
                <td className="num muted">{row.lastDate ?? '—'}</td>
              </tr>
            ))}
            {data.multiPairs.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  none
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Section>

      <Section
        title="co-occurring often, but not connected"
        hint="Entities appearing in the same events at least 3 times, with no direct entity↔entity edge. The usual suspects for surprising trends (and for under-linking)."
      >
        <table className="stat-table">
          <thead>
            <tr>
              <th>pair</th>
              <th className="num">shared events</th>
              <th className="num">mentions a / b</th>
              <th className="num">edges</th>
            </tr>
          </thead>
          <tbody>
            {data.coOccurring.map((row) => (
              <tr key={row.key}>
                <td>
                  {row.a} <span className="muted">↔</span> {row.b}
                </td>
                <td className="num">{row.shared}</td>
                <td className="num muted">
                  {row.mentionsA} / {row.mentionsB}
                </td>
                <td className="num muted">{row.edges === 0 ? 'none' : row.edges}</td>
              </tr>
            ))}
            {data.coOccurring.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  none
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Section>

      <Section
        title="most mentioned vs most connected"
        hint="A large gap between the two columns means the journal talks about something constantly but the graph has little to say about how it relates."
      >
        <table className="stat-table">
          <thead>
            <tr>
              <th>entity</th>
              <th className="num">events</th>
              <th className="num">relations</th>
              <th>description</th>
            </tr>
          </thead>
          <tbody>
            {data.hubs.map((row) => (
              <tr key={row.id}>
                <td>{row.caption}</td>
                <td className="num">{row.mentions}</td>
                <td className={`num ${row.gap > 3 ? 'warn' : ''}`}>{row.relations}</td>
                <td className="muted clip-2">{row.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <div className="stat-split">
        <Section title="edge captions" hint="One-off captions rarely generalize; the long tail is where noise lives.">
          <table className="stat-table">
            <thead>
              <tr>
                <th>caption</th>
                <th className="num">edges</th>
                <th className="num">share</th>
              </tr>
            </thead>
            <tbody>
              {data.captions.map((row) => (
                <tr key={row.caption}>
                  <td>{row.caption}</td>
                  <td className="num">{row.count}</td>
                  <td className="num muted">{row.share}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section title="retired relationships" hint="Relationships that ended and were not replaced.">
          <table className="stat-table">
            <thead>
              <tr>
                <th>edge</th>
                <th className="num">retired by</th>
              </tr>
            </thead>
            <tbody>
              {data.retired.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.from} <span className="muted">--{row.caption}--&gt;</span> {row.to}
                  </td>
                  <td className="num muted">{row.date ?? row.by ?? '—'}</td>
                </tr>
              ))}
              {data.retired.length === 0 ? (
                <tr>
                  <td colSpan={2} className="muted">
                    none
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Section>
      </div>

      <Section
        title="revived relationships"
        hint="Relationships that ended and came back. A high weight on a revival means the relationship keeps returning."
      >
        <table className="stat-table">
          <thead>
            <tr>
              <th>relationship</th>
              <th>caption</th>
              <th className="num">w</th>
              <th>revived by</th>
              <th>previous retirement</th>
            </tr>
          </thead>
          <tbody>
            {data.revived.map((row) => (
              <tr key={`${row.id}-${row.revivedSeq}`}>
                <td>
                  {row.from} <span className="muted">{row.arrow}</span> {row.to}
                </td>
                <td className="captions">{row.caption}</td>
                <td className="num">{row.weight}</td>
                <td className="muted">
                  {row.revivedDate ?? '—'} <span className="mono">{row.revivedBy ?? ''}</span>
                </td>
                <td className="muted">
                  {row.retiredDate ?? '—'} <span className="mono">{row.retiredBy ?? ''}</span>
                </td>
              </tr>
            ))}
            {data.revived.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  none
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Section>

      <Section
        title="refusals and repairs"
        hint="What the compiler refused during this run. Refusals are fixed in the following repair round; unresolved ones abort the compile."
      >
        <table className="stat-table">
          <thead>
            <tr>
              <th>code</th>
              <th className="num">count</th>
            </tr>
          </thead>
          <tbody>
            {refusals.byCode.map((row) => (
              <tr key={row.code}>
                <td>{row.code}</td>
                <td className="num">{row.count}</td>
              </tr>
            ))}
            {refusals.byCode.length === 0 ? (
              <tr>
                <td colSpan={2} className="muted">
                  none
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {refusals.days.length > 0 ? (
          <table className="stat-table">
            <thead>
              <tr>
                <th>day</th>
                <th className="num">events</th>
                <th className="num">repair rounds</th>
              </tr>
            </thead>
            <tbody>
              {refusals.days.map((day) => (
                <tr key={day.date}>
                  <td>{day.date}</td>
                  <td className="num">{day.events}</td>
                  <td className={`num ${day.repair_rounds > 0 ? 'warn' : 'muted'}`}>{day.repair_rounds}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Section>

      <Section title="events per month" hint="Density of the journal itself.">
        <div className="bars">
          {data.months.map((month) => (
            <div key={month.month} className="bar-row">
              <span className="bar-label">{month.month}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${(month.count / data.maxMonth) * 100}%` }} />
              </span>
              <span className="bar-value">{month.count}</span>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function Card({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="stat-card">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="stat-section">
      <h2>{title}</h2>
      {hint ? <p className="stat-hint">{hint}</p> : null}
      {children}
    </section>
  );
}

function computeStats(index: GraphIndex, changelog: ChangelogEntry[], entries: Entry[]) {
  const entities = [...index.nodes.values()].filter(isEntity);
  const events = [...index.nodes.values()].filter(isEvent);
  const relations = index.edges.filter((edge) => edge.from.startsWith('ent_') && edge.to.startsWith('ent_'));

  const seqDate = new Map<number, string>();
  for (const event of events) seqDate.set(event.seq, event.datestamp);

  const seqOf = new Map<string, number>(events.map((event) => [event.id, event.seq]));
  const dateOfEvent = new Map<string, string>(events.map((event) => [event.id, event.datestamp]));

  // entity -> events that build it
  const entityEvents = new Map<string, Set<string>>();
  for (const edge of index.edges) {
    if (edge.caption !== 'builds' || !seqOf.has(edge.from)) continue;
    const set = entityEvents.get(edge.to) ?? new Set<string>();
    set.add(edge.from);
    entityEvents.set(edge.to, set);
  }

  const entityRelations = new Map<string, number>();
  for (const edge of relations) {
    if (edge.retired) continue;
    for (const id of [edge.from, edge.to]) entityRelations.set(id, (entityRelations.get(id) ?? 0) + 1);
  }

  const nameOf = (id: string) => {
    const node = index.nodes.get(id);
    return node && !isEvent(node) ? node.caption : id;
  };

  // 1) multi-edge pairs
  const pairs = new Map<string, { a: string; b: string; edges: EdgeNode[] }>();
  for (const edge of relations) {
    const key = pairKey(edge.from, edge.to);
    const existing = pairs.get(key);
    if (existing) existing.edges.push(edge);
    else pairs.set(key, { a: edge.from, b: edge.to, edges: [edge] });
  }
  const multiPairs = [...pairs.values()]
    .filter((pair) => pair.edges.length > 1)
    .map((pair) => {
      const active = pair.edges.filter((edge) => !edge.retired);
      const lastSeq = Math.max(0, ...pair.edges.map((edge) => index.edgeLastSeq.get(edge.id) ?? 0));
      return {
        key: pairKey(pair.a, pair.b),
        a: nameOf(pair.a),
        b: nameOf(pair.b),
        active: active.length,
        retired: pair.edges.length - active.length,
        captions: pair.edges.map((edge) => ({
          caption: edge.caption,
          retired: edge.retired,
          arrow: edge.from === pair.a ? '→' : '←',
        })),
        lastDate: seqDate.get(lastSeq) ?? null,
      };
    })
    .sort((left, right) => right.active + right.retired - (left.active + left.retired))
    .slice(0, 30);

  // 2) co-occurrence without a direct relation
  const shared = new Map<string, number>();
  for (const eventIds of entityEvents.values()) {
    const ids = [...eventIds];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = pairKey(ids[i]!, ids[j]!);
        shared.set(key, (shared.get(key) ?? 0) + 1);
      }
    }
  }
  const directPairs = new Set<string>();
  for (const edge of index.edges) {
    if (edge.from.startsWith('ent_') && edge.to.startsWith('ent_')) {
      directPairs.add(pairKey(edge.from, edge.to));
    }
  }
  const coOccurring = [...shared.entries()]
    .filter(([key, count]) => count >= 3 && !directPairs.has(key))
    .map(([key, count]) => {
      const [a, b] = key.split('\u0000') as [string, string];
      return {
        key,
        a: nameOf(a),
        b: nameOf(b),
        shared: count,
        mentionsA: entityEvents.get(a)?.size ?? 0,
        mentionsB: entityEvents.get(b)?.size ?? 0,
        edges: index.edges.filter(
          (edge) => pairKey(edge.from, edge.to) === key,
        ).length,
      };
    })
    .sort((left, right) => right.shared - left.shared)
    .slice(0, 25);

  // 3) hubs: mentioned vs connected
  const hubs = entities
    .map((entity: EntityNode) => {
      const mentions = entityEvents.get(entity.id)?.size ?? 0;
      const relationCount = entityRelations.get(entity.id) ?? 0;
      return {
        id: entity.id,
        caption: entity.caption,
        description: entity.description,
        mentions,
        relations: relationCount,
        gap: mentions - relationCount,
      };
    })
    .filter((row) => row.mentions > 0)
    .sort((left, right) => right.gap - left.gap)
    .slice(0, 15);

  // 4) caption distribution
  const captionCounts = new Map<string, number>();
  for (const edge of index.edges) captionCounts.set(edge.caption, (captionCounts.get(edge.caption) ?? 0) + 1);
  const captionRows = [...captionCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 18)
    .map(([captionText, count]) => ({
      caption: captionText,
      count,
      share: `${Math.round((count / index.edges.length) * 100)}%`,
    }));

  // 5) retired edges
  const retired = index.edges
    .filter((edge) => edge.retired)
    .map((edge) => {
      const seq = index.edgeLastSeq.get(edge.id) ?? 0;
      return {
        id: edge.id,
        from: nameOf(edge.from),
        to: nameOf(edge.to),
        caption: edge.caption,
        by: edge.retired_by,
        date: edge.retired_by ? dateOfEvent.get(edge.retired_by) ?? seqDate.get(seq) ?? null : seqDate.get(seq) ?? null,
      };
    });

  // 6) events per month
  const monthCounts = new Map<string, number>();
  for (const event of events) {
    const month = event.datestamp.slice(0, 7);
    monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);
  }
  const months = [...monthCounts.entries()]
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([month, count]) => ({ month, count }));

  // 7) revived relationships: pair the revive with the retirement it undid
  const revived = (() => {
    const lastRetire = new Map<string, ChangelogEntry>();
    const rows: {
      id: string;
      from: string;
      to: string;
      arrow: string;
      caption: string;
      weight: number;
      revivedBy?: string;
      revivedDate?: string;
      revivedSeq: number;
      retiredBy?: string;
      retiredDate?: string;
    }[] = [];
    for (const entry of [...changelog].sort((left, right) => left.seq - right.seq)) {
      if (entry.target.kind !== 'edge') continue;
      const edge = index.edgeById.get(entry.target.id);
      if (!edge) continue;
      if (entry.op === 'edge.retire') {
        lastRetire.set(edge.id, entry);
        continue;
      }
      if (entry.op !== 'edge.revive') continue;
      const retire = lastRetire.get(edge.id);
      lastRetire.delete(edge.id);
      rows.push({
        id: edge.id,
        from: nameOf(edge.from),
        to: nameOf(edge.to),
        arrow: edge.bidirectional ? '↔' : '→',
        caption: edge.caption,
        weight: edge.weight ?? 1,
        revivedBy: entry.event_ids[0],
        revivedDate: entry.event_ids[0] ? dateOfEvent.get(entry.event_ids[0]) : undefined,
        revivedSeq: entry.seq,
        retiredBy: retire?.event_ids[0],
        retiredDate: retire?.event_ids[0] ? dateOfEvent.get(retire.event_ids[0]) : undefined,
      });
    }
    return rows.reverse().slice(0, 30);
  })();

  const orphanEvents = events.filter(
    (event) => !index.edges.some((edge) => edge.from === event.id),
  ).length;

  return {
    counts: {
      events: events.length,
      entities: entities.length,
      edges: index.edges.length,
      retired: index.edges.filter((edge) => edge.retired).length,
      relations: relations.filter((edge) => !edge.retired).length,
      orphanEvents,
      orphanEntities: entities.filter((entity) => (entityEvents.get(entity.id)?.size ?? 0) === 0).length,
    },
    entities,
    multiPairs,
    coOccurring,
    hubs: hubs as (EntityNode & { mentions: number; relations: number; gap: number })[],
    captions: captionRows,
    retired,
    revived,
    months,
    maxMonth: Math.max(1, ...months.map((month) => month.count)),
    changelogSize: changelog.length,
    entryCount: entries.length,
  };
}

function summarizeRefusals(report: Payload['report']): {
  byCode: { code: string; count: number }[];
  total: number;
  rounds: number;
  days: DayReport[];
} {
  const keyOf = (refusal: Refusal): string =>
    `${refusal.date}|${refusal.where}|${refusal.index}|${refusal.code}|${refusal.round}`;
  const unresolved = new Set((report?.unresolved ?? []).map(keyOf));
  const counts = new Map<string, number>();
  for (const refusal of report?.refusals ?? []) {
    const code = unresolved.has(keyOf(refusal)) ? `${refusal.code} (unresolved)` : refusal.code;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  const byCode = [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([code, count]) => ({ code, count }));
  const days = report?.days ?? [];
  return {
    byCode,
    total: (report?.refusals ?? []).length,
    rounds: days.reduce((sum, day) => sum + (day.repair_rounds ?? 0), 0),
    days,
  };
}
