import { useEffect, useMemo, useState } from 'react';
import type { GraphIndex } from './App.tsx';
import { STATE_ORDER, isEvent, stateGlyph, stateMeta } from './types.ts';
import type { DisplayState, EdgeNode, NodeRecord } from './types.ts';

const PAGE_SIZE = 15;

/** Arrow colour follows the state. Bundles take their best (most trustworthy) state. */
function markerFor(edges: EdgeNode[]): string {
  const state = bestState(edges);
  return state === 'unmarked' ? 'url(#arrow)' : `url(#arrow-${state})`;
}

function bestState(edges: EdgeNode[]): EdgeNode['displayState'] {
  return (
    [...edges]
      .map((edge) => edge.displayState)
      .sort((a, b) => STATE_ORDER[a] - STATE_ORDER[b])[0] ?? 'unmarked'
  );
}

const W = 1100;
const MIN_H = 620;
const CX = W / 2;
const GAP = 16;

const FOCUS_W = 1400;
const FOCUS_MARGIN = 280;

const ENTITY_FONT = 13;
const ENTITY_CHAR = 7.4;
const ENTITY_PAD = 28;
const ENTITY_LINE = 19;
const ENTITY_MAX = 360;
const ENTITY_MIN = 150;

const EVENT_FONT = 12;
const EVENT_CHAR = 8.2;
const EVENT_PAD = 26;
const EVENT_HEIGHT = 42;
const EVENT_MIN = 150;

const CARD_FONT = 11;
const CARD_CHAR = 6.1;
const CARD_LINE = 14;
const CARD_META_LINE = 12;
const CARD_PAD = 10;
const CARD_ROW_GAP = 8;
const CARD_ARROW = 14;
const CARD_MIN = 240;
const CARD_MAX = 380;

type Side = 'left' | 'right';

type Measured = {
  node: NodeRecord;
  width: number;
  height: number;
  lines: string[];
};

type Placed = Measured & { x: number; y: number };

/** One node box on one side; a neighbour with edges both ways yields two instances. */
type Instance = {
  key: string;
  node: NodeRecord;
  side: Side;
  edges: EdgeNode[];
};

type Row = { edgeId: string; glyph: string; state: DisplayState; lines: string[]; meta: string; height: number };

type Card = { width: number; height: number; rows: Row[] };

type Props = {
  index: GraphIndex;
  /** The centered node, or null when an edge is selected on its own. */
  selected: NodeRecord | null;
  /** Set when the selection is an edge: the graph shows only its two entities. */
  selectedEdge: EdgeNode | null;
  showRetired: boolean;
  hideEvents: boolean;
  onSelect: (id: string) => void;
};

function wrap(text: string, maxChars: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [''];

  const words: string[] = [];
  for (const word of clean.split(' ')) {
    if (word.length <= maxChars) {
      words.push(word);
      continue;
    }
    for (let index = 0; index < word.length; index += maxChars) {
      words.push(word.slice(index, index + maxChars));
    }
  }

  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (!line) {
      line = word;
    } else if (line.length + 1 + word.length <= maxChars) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Events are shown as their id only (the full text lives in the details panel).
 * Entities are shown as their caption only, wrapped to fit the box.
 */
function measure(node: NodeRecord, isCenter: boolean): Measured {
  if (isEvent(node)) {
    const id = node.id;
    return {
      node,
      width: Math.max(EVENT_MIN, id.length * EVENT_CHAR + EVENT_PAD),
      height: EVENT_HEIGHT,
      lines: [id],
    };
  }

  const max = isCenter ? ENTITY_MAX + 60 : ENTITY_MAX;
  const min = ENTITY_MIN;
  const maxChars = Math.floor((max - ENTITY_PAD) / ENTITY_CHAR);
  let lines = wrap(node.caption, maxChars);
  const longest = Math.max(...lines.map((line) => line.length), 1);
  const width = Math.min(max, Math.max(min, longest * ENTITY_CHAR + ENTITY_PAD));
  lines = wrap(node.caption, Math.floor((width - ENTITY_PAD) / ENTITY_CHAR));

  return {
    node,
    width,
    height: Math.max(46, lines.length * ENTITY_LINE + 22),
    lines,
  };
}

/** Full list of one bundle's relations: caption, weight, recency, retirement. */
function measureCard(edges: EdgeNode[], centerId: string, index: GraphIndex): Card {
  const longest = Math.max(...edges.map((edge) => edge.caption.length), 1);
  const width = Math.min(
    CARD_MAX,
    Math.max(CARD_MIN, longest * CARD_CHAR + CARD_PAD * 2 + CARD_ARROW),
  );
  const maxChars = Math.max(12, Math.floor((width - CARD_PAD * 2 - CARD_ARROW) / CARD_CHAR));

  const ordered = [...edges].sort(
    (a, b) => STATE_ORDER[a.displayState] - STATE_ORDER[b.displayState] || b.weight - a.weight,
  );
  const rows = ordered.map((edge) => {
    const lines = wrap(edge.caption, maxChars);
    const lastEvent = edge.lastEventId ? index.nodes.get(edge.lastEventId) : undefined;
    const date = lastEvent && isEvent(lastEvent) ? lastEvent.datestamp : '';
    const meta = [`w${edge.weight ?? 0}`, date, stateMeta(edge)].filter(Boolean).join(' · ');
    const glyph = edge.bidirectional ? '↔' : edge.from === centerId ? '→' : '←';
    return {
      edgeId: edge.id,
      glyph,
      state: edge.displayState,
      lines,
      meta,
      height: lines.length * CARD_LINE + CARD_META_LINE,
    };
  });

  const height =
    CARD_PAD * 2 +
    rows.reduce((sum, row) => sum + row.height, 0) +
    CARD_ROW_GAP * Math.max(rows.length - 1, 0);

  return { width, height, rows };
}

function anchor(from: Placed, to: Placed, pad: number): { x: number; y: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const halfW = from.width / 2 + pad;
  const halfH = from.height / 2 + pad;
  const tx = Math.abs(ux) > 0.0001 ? halfW / Math.abs(ux) : Number.POSITIVE_INFINITY;
  const ty = Math.abs(uy) > 0.0001 ? halfH / Math.abs(uy) : Number.POSITIVE_INFINITY;
  const t = Math.min(tx, ty);
  return { x: from.x + ux * t, y: from.y + uy * t };
}

export function Graph({ index, selected, selectedEdge, showRetired, hideEvents, onSelect }: Props) {
  const [pages, setPages] = useState<Record<Side, number>>({ left: 0, right: 0 });
  /** Instance key of the bundle whose pair view is open; null = normal graph. */
  const [focused, setFocused] = useState<string | null>(null);

  useEffect(() => {
    setPages({ left: 0, right: 0 });
    setFocused(null);
  }, [selected?.id, selectedEdge?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFocused(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const layout = useMemo(() => {
    // An edge selected on its own: only its two entities and the edge itself.
    if (selectedEdge) {
      const from = index.nodes.get(selectedEdge.from);
      const to = index.nodes.get(selectedEdge.to);
      if (from && to) {
        const card = measureCard([selectedEdge], selectedEdge.from, index);
        const height = Math.max(MIN_H, card.height + 240);
        return {
          mode: 'edge' as const,
          width: FOCUS_W,
          height,
          center: { ...measure(from, true), x: FOCUS_MARGIN, y: height / 2 },
          neighbour: { ...measure(to, false), x: FOCUS_W - FOCUS_MARGIN, y: height / 2 },
          card: { ...card, x: FOCUS_W / 2 - card.width / 2, y: height / 2 - card.height / 2 },
          edge: selectedEdge,
        };
      }
    }
    if (!selected) {
      const blank = { node: { type: 'entity', id: '', caption: '', description: '' } as NodeRecord, width: 0, height: 0, lines: [] as string[], x: CX, y: MIN_H / 2 };
      return {
        mode: 'browse' as const,
        center: blank,
        placements: [],
        height: MIN_H,
        width: W,
        neighborCount: 0,
        relationCount: 0,
        totals: { left: 0, right: 0 },
      };
    }

    const incident = (index.incident.get(selected.id) ?? []).filter((edge) => {
      if (!showRetired && edge.retired) return false;
      if (hideEvents) {
        const otherId = edge.from === selected.id ? edge.to : edge.from;
        const other = index.nodes.get(otherId);
        if (other && isEvent(other)) return false;
      }
      return true;
    });

    // Group incident edges into (side, neighbour) instances. A neighbour that has
    // both incoming and outgoing relations therefore appears on both sides.
    const instanceMap = new Map<string, Instance>();
    for (const edge of incident) {
      const otherId = edge.from === selected.id ? edge.to : edge.from;
      if (otherId === selected.id) continue;
      const other = index.nodes.get(otherId);
      if (!other) continue;
      const side: Side = edge.from === selected.id || edge.bidirectional ? 'right' : 'left';
      const key = `${side}:${otherId}`;
      const existing = instanceMap.get(key);
      if (existing) existing.edges.push(edge);
      else instanceMap.set(key, { key, node: other, side, edges: [edge] });
    }

    for (const instance of instanceMap.values()) {
      instance.edges.sort(
        (a, b) =>
          (index.edgeLastSeq.get(b.id) ?? 0) - (index.edgeLastSeq.get(a.id) ?? 0) ||
          a.caption.localeCompare(b.caption),
      );
    }

    // Focused pair view: only the selected node, one neighbour, and the full list
    // of their relations as a box sitting on the edge between them.
    const focusedInstance = focused ? instanceMap.get(focused) : undefined;
    if (focusedInstance) {
      const card = measureCard(focusedInstance.edges, selected.id, index);
      const height = Math.max(MIN_H, card.height + 240);
      const center: Placed = { ...measure(selected, true), x: FOCUS_MARGIN, y: height / 2 };
      const neighbour: Placed = {
        ...measure(focusedInstance.node, false),
        x: FOCUS_W - FOCUS_MARGIN,
        y: height / 2,
      };
      return {
        mode: 'focus' as const,
        width: FOCUS_W,
        height,
        center,
        neighbour,
        card: {
          ...card,
          x: FOCUS_W / 2 - card.width / 2,
          y: height / 2 - card.height / 2,
        },
        instance: focusedInstance,
        relationCount: incident.length,
      };
    }

    const bySide: Record<Side, Instance[]> = { left: [], right: [] };
    for (const instance of instanceMap.values()) bySide[instance.side].push(instance);

    // Trust first (durable … unmarked), then weight, then recency, then alphabetical.
    const recency = (instance: Instance) =>
      Math.max(0, ...instance.edges.map((edge) => index.edgeLastSeq.get(edge.id) ?? 0));
    const stateOf = (instance: Instance) =>
      Math.min(...instance.edges.map((edge) => STATE_ORDER[edge.displayState]));
    const weightOf = (instance: Instance) =>
      Math.max(0, ...instance.edges.map((edge) => edge.weight ?? 0));
    const compare = (a: Instance, b: Instance) => {
      const byState = stateOf(a) - stateOf(b);
      if (byState !== 0) return byState;
      const byWeight = weightOf(b) - weightOf(a);
      if (byWeight !== 0) return byWeight;
      const delta = recency(b) - recency(a);
      if (delta !== 0) return delta;
      const captionA = isEvent(a.node) ? a.node.datestamp : a.node.caption;
      const captionB = isEvent(b.node) ? b.node.datestamp : b.node.caption;
      return captionA.localeCompare(captionB);
    };
    bySide.left.sort(compare);
    bySide.right.sort(compare);

    const totals = { left: bySide.left.length, right: bySide.right.length };

    const columns = (['left', 'right'] as Side[]).map((side) => {
      const page = Math.min(pages[side], Math.max(Math.ceil(totals[side] / PAGE_SIZE) - 1, 0));
      const visible = bySide[side].slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
      const measured = visible.map((instance) => ({ instance, box: measure(instance.node, false) }));
      const total =
        measured.reduce((sum, item) => sum + item.box.height, 0) +
        GAP * Math.max(measured.length - 1, 0);
      return { side, measured, total };
    });

    const H = Math.max(MIN_H, Math.max(...columns.map((column) => column.total)) + 120);
    const center: Placed = { ...measure(selected, true), x: CX, y: H / 2 };

    const placements: { instance: Instance; box: Placed }[] = [];
    for (const column of columns) {
      let y = (H - column.total) / 2;
      for (const item of column.measured) {
        placements.push({
          instance: item.instance,
          box: {
            ...item.box,
            x: column.side === 'left' ? 240 : W - 240,
            y: y + item.box.height / 2,
          },
        });
        y += item.box.height + GAP;
      }
    }

    const neighborCount = new Set(
      incident.map((edge) => (edge.from === selected.id ? edge.to : edge.from)),
    ).size;

    return {
      mode: 'browse' as const,
      center,
      placements,
      height: H,
      width: W,
      neighborCount,
      relationCount: incident.length,
      totals,
    };
  }, [index, selected, selectedEdge, showRetired, hideEvents, pages, focused]);

  const placements = layout.mode === 'browse' ? layout.placements : [];
  const totals = layout.mode === 'browse' ? layout.totals : { left: 0, right: 0 };

  return (
    <div className="graph-wrap">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="graph"
        style={{ height: 'auto', aspectRatio: `${layout.width} / ${layout.height}` }}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrowhead" />
          </marker>
          <marker id="arrow-retired" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="arrowhead-retired" />
          </marker>
          {(['durable', 'temporary', 'expired', 'ended'] as const).map((state) => (
            <marker
              key={state}
              id={`arrow-${state}`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" className={`arrowhead-${state}`} />
            </marker>
          ))}
        </defs>

        {layout.mode === 'edge' ? (
          <>
            <BundleLine
              edges={[layout.edge]}
              centerId={layout.edge.from}
              from={layout.center}
              to={layout.neighbour}
            />
            <RelationCard card={layout.card} onSelect={onSelect} />
            <Node entry={layout.center} isCenter onSelect={onSelect} />
            <Node entry={layout.neighbour} isCenter={false} onSelect={onSelect} />
          </>
        ) : layout.mode === 'focus' ? (
          <>
            <BundleLine
              edges={layout.instance.edges}
              centerId={selected?.id ?? ''}
              from={layout.center}
              to={layout.neighbour}
            />
            <RelationCard card={layout.card} onSelect={onSelect} />
            <Node entry={layout.center} isCenter onSelect={onSelect} />
            <Node entry={layout.neighbour} isCenter={false} onSelect={onSelect} />
          </>
        ) : (
          <>
            {placements.map((placement) =>
              placement.instance.edges.length === 1 ? (
                <Edge
                  key={placement.instance.key}
                  edge={placement.instance.edges[0]!}
                  from={layout.center}
                  to={placement.box}
                  onSelect={onSelect}
                />
              ) : (
                <BundleBadge
                  key={placement.instance.key}
                  edges={placement.instance.edges}
                  centerId={selected?.id ?? ''}
                  from={layout.center}
                  to={placement.box}
                  onOpen={() => setFocused(placement.instance.key)}
                />
              ),
            )}
            {placements.map((placement) => (
              <Node
                key={placement.instance.key}
                entry={placement.box}
                isCenter={false}
                onSelect={onSelect}
              />
            ))}
            <Node entry={layout.center} isCenter onSelect={onSelect} />
          </>
        )}
      </svg>

      {layout.mode === 'focus' ? (
        <button className="focus-back" onClick={() => setFocused(null)}>
          ← all relations
        </button>
      ) : null}

      <div className="graph-legend">
        <span className="state-durable">● durable</span>
        <span className="state-temporary">◐ temporary</span>
        <span className="state-expired">○ past expiry</span>
        <span className="state-ended">✕ ended</span>
        <span>no glyph · no expectation</span>
      </div>

      <div className="graph-hint">
        {layout.mode === 'focus' ? (
          <>
            {layout.instance.edges.length} relations with{' '}
            {isEvent(layout.instance.node) ? layout.instance.node.id : layout.instance.node.caption}
            {' · Esc or ← to go back'}
          </>
        ) : (
          <>
            click a neighbour to center it · {layout.neighborCount} neighbours · {layout.relationCount} relations
            {placements.some((placement) => placement.instance.edges.length > 1)
              ? ' · ×N opens all relations'
              : ''}
          </>
        )}
      </div>

      {layout.mode === 'browse'
        ? (['left', 'right'] as Side[]).map((side) =>
            totals[side] > PAGE_SIZE ? (
              <Pager
                key={side}
                side={side}
                page={Math.min(pages[side], Math.max(Math.ceil(totals[side] / PAGE_SIZE) - 1, 0))}
                total={totals[side]}
                onChange={(page) => setPages((previous) => ({ ...previous, [side]: page }))}
              />
            ) : null,
          )
        : null}
    </div>
  );
}

function Pager({
  side,
  page,
  total,
  onChange,
}: {
  side: Side;
  page: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const lastPage = Math.ceil(total / PAGE_SIZE) - 1;
  const start = page * PAGE_SIZE + 1;
  const end = Math.min(total, start + PAGE_SIZE - 1);
  return (
    <div className={`pager ${side}`}>
      <button disabled={page === 0} onClick={() => onChange(page - 1)}>
        ‹
      </button>
      <span>
        {start}–{end} of {total} · page {page + 1}/{lastPage + 1}
      </span>
      <button disabled={page >= lastPage} onClick={() => onChange(page + 1)}>
        ›
      </button>
    </div>
  );
}

/** One relation: a straight line with its caption and state glyph at the midpoint. */
function Edge({
  edge,
  from,
  to,
  onSelect,
}: {
  edge: EdgeNode;
  from: Placed;
  to: Placed;
  onSelect: (id: string) => void;
}) {
  const start = anchor(from, to, 4);
  const end = anchor(to, from, 4);
  const retired = edge.retired;
  const marker = markerFor([edge]);
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;

  return (
    <g className={`edge ${retired ? 'retired' : ''} state-${edge.displayState}`}>
      <title>
        {`${edge.caption} · ${stateMeta(edge) || 'no expectation declared'} · click for the edge view`}
      </title>
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        markerEnd={marker}
        markerStart={edge.bidirectional ? marker : undefined}
        onClick={() => onSelect(edge.id)}
      />
      <text x={midX} y={midY - 6} className="edge-label" onClick={() => onSelect(edge.id)}>
        {[stateGlyph(edge.displayState), edge.caption].filter(Boolean).join(' ')}
      </text>
      {edge.bidirectional ? <text x={midX} y={midY + 14} className="edge-sub">⇄</text> : null}
    </g>
  );
}

/** Several relations collapsed to one connector; the count opens the pair view. */
function BundleBadge({
  edges,
  centerId,
  from,
  to,
  onOpen,
}: {
  edges: EdgeNode[];
  centerId: string;
  from: Placed;
  to: Placed;
  onOpen: () => void;
}) {
  const start = anchor(from, to, 4);
  const end = anchor(to, from, 4);
  const retired = edges.every((edge) => edge.retired);
  const marker = markerFor(edges);
  const outgoing = edges.some((edge) => edge.from === centerId && !edge.bidirectional);
  const incoming = edges.some((edge) => edge.to === centerId && !edge.bidirectional);
  const mutual = edges.some((edge) => edge.bidirectional);
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  const label = `×${edges.length}`;
  const width = 22 + label.length * 7;

  return (
    <g className={`edge bundle ${retired ? 'retired' : ''} state-${bestState(edges)}`}>
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        markerEnd={outgoing || mutual ? marker : undefined}
        markerStart={incoming || mutual ? marker : undefined}
      />
      <g className="edge-badge" onClick={onOpen} role="button">
        <title>{edges.length} relations — click to list them</title>
        <rect x={midX - width / 2} y={midY - 9} width={width} height={18} rx={9} />
        <text x={midX} y={midY + 4} textAnchor="middle">
          {label}
        </text>
      </g>
    </g>
  );
}

/** Connector of the focused pair view (the card covers its middle). */
function BundleLine({
  edges,
  centerId,
  from,
  to,
}: {
  edges: EdgeNode[];
  centerId: string;
  from: Placed;
  to: Placed;
}) {
  const start = anchor(from, to, 4);
  const end = anchor(to, from, 4);
  const retired = edges.every((edge) => edge.retired);
  const marker = markerFor(edges);
  const outgoing = edges.some((edge) => edge.from === centerId && !edge.bidirectional);
  const incoming = edges.some((edge) => edge.to === centerId && !edge.bidirectional);
  const mutual = edges.some((edge) => edge.bidirectional);

  return (
    <g className={`edge bundle ${retired ? 'retired' : ''} state-${bestState(edges)}`}>
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        markerEnd={outgoing || mutual ? marker : undefined}
        markerStart={incoming || mutual ? marker : undefined}
      />
    </g>
  );
}

function RelationCard({
  card,
  onSelect,
}: {
  card: Card & { x: number; y: number };
  onSelect: (id: string) => void;
}) {
  let top = CARD_PAD;
  const rows = card.rows.map((row) => {
    const rowTop = top;
    top += row.height + CARD_ROW_GAP;
    return { ...row, top: rowTop };
  });

  return (
    <g className="rel-card" transform={`translate(${card.x}, ${card.y})`}>
      <rect width={card.width} height={card.height} rx={12} />
      {rows.map((row, index) => (
        <g key={index} className={`state-${row.state}`} onClick={() => onSelect(row.edgeId)}>
          <title>{`${row.meta || 'relation'} · click for the edge view`}</title>
          <rect x={0} y={row.top - 4} width={card.width} height={row.height + 6} className="rel-hit" />
          <text x={CARD_PAD} y={row.top + CARD_FONT} className="rel-arrow">
            {row.glyph}
          </text>
          {row.lines.map((line, lineIndex) => (
            <text
              key={lineIndex}
              x={CARD_PAD + CARD_ARROW}
              y={row.top + CARD_FONT + lineIndex * CARD_LINE}
              className="rel-caption"
            >
              {line}
            </text>
          ))}
          <text
            x={CARD_PAD + CARD_ARROW}
            y={row.top + CARD_FONT + row.lines.length * CARD_LINE}
            className="rel-meta"
          >
            {[stateGlyph(row.state), row.meta].filter(Boolean).join(' ')}
          </text>
        </g>
      ))}
    </g>
  );
}

function Node({
  entry,
  isCenter,
  onSelect,
}: {
  entry: Placed;
  isCenter: boolean;
  onSelect: (id: string) => void;
}) {
  const { node, x, y, width, height, lines } = entry;
  const event = isEvent(node);
  const top = y - height / 2;
  const left = x - width / 2;
  const className = `node ${event ? 'event' : 'entity'} ${isCenter ? 'center' : ''}`;

  // Coordinates here are local to the translated <g>; adding `top` (or `left`)
  // again is what pushed captions hundreds of pixels below their boxes.
  const lineHeight = event ? 0 : ENTITY_LINE;
  const blockHeight = lines.length * lineHeight;
  const firstY = event
    ? height / 2 + EVENT_FONT * 0.36
    : (height - blockHeight) / 2 + ENTITY_FONT * 0.85;

  return (
    <g className={className} transform={`translate(${left}, ${top})`} onClick={() => onSelect(node.id)}>
      <rect width={width} height={height} rx={event ? 8 : 16} />
      {lines.map((line, index) => (
        <text
          key={index}
          x={width / 2}
          y={firstY + index * lineHeight}
          textAnchor="middle"
          className={event ? 'node-label mono-label' : 'node-label'}
        >
          {line}
        </text>
      ))}
    </g>
  );
}
