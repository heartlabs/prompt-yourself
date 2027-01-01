import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { DISPLAY_STATES } from '../src/graph/derive.ts';
import type { DisplayState, EdgeView } from '../src/graph/derive.ts';
import type { GraphIndex, ViewNode } from '../src/view/index.ts';
import { nodeName, STATE_GLYPH, stateLabel } from '../src/view/labels.ts';
import { bestState, edgesBetween, neighboursOf, pageOf } from '../src/view/neighbours.ts';
import type { Filter, Neighbour, Page, Side } from '../src/view/neighbours.ts';
import type { Select } from './parts.tsx';

const PAGE_SIZE = 15;
const SIDES: Side[] = ['left', 'right'];

const W = 1100;
const MIN_H = 620;
const COLUMN_X: Record<Side, number> = { left: 240, right: W - 240 };
const GAP = 16;

const FOCUS_W = 1400;
const FOCUS_MARGIN = 280;

/** Text sizes of a node: SVG does not wrap, so the lines are measured by their characters. */
const NODE_TEXT = {
  entity: { char: 7.4, line: 19, padX: 28, padY: 24, min: 150, max: 360 },
  event: { char: 6.4, line: 16, padX: 24, padY: 20, min: 150, max: 340 },
};

const CARD_FONT = 11;
const CARD_CHAR = 6.1;
const CARD_LINE = 14;
const CARD_META_LINE = 12;
const CARD_PAD = 10;
const CARD_ROW_GAP = 8;
const CARD_ARROW = 14;
const CARD_MIN = 240;
const CARD_MAX = 380;

type Box = { node: ViewNode; width: number; height: number; lines: string[] };
type Placed = Box & { x: number; y: number };

type CardRow = { edge: EdgeView; glyph: string; lines: string[]; meta: string; top: number; height: number };
type Card = { width: number; height: number; rows: CardRow[] };

type Props = {
  index: GraphIndex;
  /** A node, or an edge: then the graph shows only its two entities. */
  selectedId: string;
  filter: Filter;
  onSelect: Select;
  /** The neighbour whose focused view is open at the start. */
  initialFocus?: string | null;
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

/** An entity shows its caption, an event its date and its whole description. */
function measure(node: ViewNode): Box {
  const { char, line, padX, padY, min, max } = NODE_TEXT[node.kind];
  const maxChars = Math.floor((max - padX) / char);
  const lines = node.kind === 'event' ? [node.date, ...wrap(node.description, maxChars)] : wrap(node.caption, maxChars);
  const longest = Math.max(...lines.map((text) => text.length));
  return {
    node,
    width: Math.min(max, Math.max(min, longest * char + padX)),
    height: lines.length * line + padY,
    lines,
  };
}

/** The list of edges that sits between two nodes, each edge in full. */
function measureCard(edges: EdgeView[], centerId: string): Card {
  const longest = Math.max(...edges.map((edge) => edge.caption.length));
  const width = Math.min(CARD_MAX, Math.max(CARD_MIN, longest * CARD_CHAR + CARD_PAD * 2 + CARD_ARROW));
  const maxChars = Math.floor((width - CARD_PAD * 2 - CARD_ARROW) / CARD_CHAR);

  let top = CARD_PAD;
  const rows = edges.map((edge) => {
    const lines = wrap(edge.caption, maxChars);
    const row: CardRow = {
      edge,
      glyph: edge.bidirectional ? '↔' : edge.from === centerId ? '→' : '←',
      lines,
      meta: `${STATE_GLYPH[edge.displayState]} ${stateLabel(edge)} · w${edge.weight} · ${edge.recency}`,
      top,
      height: lines.length * CARD_LINE + CARD_META_LINE,
    };
    top += row.height + CARD_ROW_GAP;
    return row;
  });
  return { width, height: top - CARD_ROW_GAP + CARD_PAD, rows };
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

export function Graph({ index, selectedId, filter, onSelect, initialFocus = null }: Props) {
  /** The neighbour whose focused view is open. */
  const [focus, setFocus] = useState<string | null>(initialFocus);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFocus(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const edge = index.edgeById.get(selectedId);
  if (edge) {
    return <PairView index={index} centerId={edge.from} otherId={edge.to} edges={[edge]} onSelect={onSelect} />;
  }
  if (focus !== null) {
    const edges = edgesBetween(index, selectedId, focus, filter);
    if (edges.length > 0) {
      return (
        <PairView index={index} centerId={selectedId} otherId={focus} edges={edges} onSelect={onSelect} onClose={() => setFocus(null)} />
      );
    }
  }
  return <NeighbourView index={index} selectedId={selectedId} filter={filter} onSelect={onSelect} onFocus={setFocus} />;
}

/** The selected node with its neighbours, incoming on the left and outgoing on the right. */
function NeighbourView({ index, selectedId, filter, onSelect, onFocus }: Omit<Props, 'initialFocus'> & { onFocus: Select }) {
  const [wanted, setWanted] = useState<Record<Side, number>>({ left: 0, right: 0 });
  const neighbours = neighboursOf(index, selectedId, filter);
  const pages: Record<Side, Page<Neighbour>> = {
    left: pageOf(neighbours.left, wanted.left, PAGE_SIZE),
    right: pageOf(neighbours.right, wanted.right, PAGE_SIZE),
  };

  const columns = SIDES.map((side) => {
    const boxes = pages[side].items.map((neighbour) => ({ neighbour, box: measure(neighbour.node) }));
    const height = boxes.reduce((sum, { box }) => sum + box.height + GAP, -GAP);
    return { side, boxes, height };
  });
  const centerBox = measure(index.nodes.get(selectedId)!);
  const height = Math.max(MIN_H, centerBox.height + 120, ...columns.map((column) => column.height + 120));
  const center: Placed = { ...centerBox, x: W / 2, y: height / 2 };
  const placed = columns.flatMap(({ side, boxes, height: used }) => {
    let top = (height - used) / 2;
    return boxes.map(({ neighbour, box }) => {
      const at: Placed = { ...box, x: COLUMN_X[side], y: top + box.height / 2 };
      top += box.height + GAP;
      return { neighbour, at };
    });
  });
  const total = new Set([...neighbours.left, ...neighbours.right].map(({ node }) => node.id)).size;

  return (
    <Canvas
      width={W}
      height={height}
      drawing={
        <>
          {placed.map(({ neighbour, at }) => (
            <Connector key={neighbour.key} neighbour={neighbour} center={center} at={at} onSelect={onSelect} onFocus={onFocus} />
          ))}
          {placed.map(({ neighbour, at }) => (
            <Node key={neighbour.key} box={at} onSelect={onSelect} />
          ))}
          <Node box={center} isCenter onSelect={onSelect} />
        </>
      }
    >
      <div className="graph-hint">click a neighbour to center it · {total} neighbours · ×N opens all edges</div>
      {SIDES.map((side) =>
        pages[side].pages > 1 ? (
          <Pager key={side} side={side} page={pages[side]} onChange={(page) => setWanted({ ...wanted, [side]: page })} />
        ) : null,
      )}
    </Canvas>
  );
}

/** Two nodes and the given edges between them, each in full. */
function PairView({ index, centerId, otherId, edges, onSelect, onClose }: {
  index: GraphIndex;
  centerId: string;
  otherId: string;
  edges: EdgeView[];
  onSelect: Select;
  onClose?: () => void;
}) {
  const card = measureCard(edges, centerId);
  const height = Math.max(MIN_H, card.height + 240);
  const from: Placed = { ...measure(index.nodes.get(centerId)!), x: FOCUS_MARGIN, y: height / 2 };
  const to: Placed = { ...measure(index.nodes.get(otherId)!), x: FOCUS_W - FOCUS_MARGIN, y: height / 2 };

  return (
    <Canvas
      width={FOCUS_W}
      height={height}
      drawing={
        <>
          <g className={`edge bundle state-${bestState(edges)}`}>
            <Line edges={edges} centerId={centerId} from={from} to={to} />
          </g>
          <EdgeCard card={card} x={(FOCUS_W - card.width) / 2} y={(height - card.height) / 2} onSelect={onSelect} />
          <Node box={from} isCenter onSelect={onSelect} />
          <Node box={to} onSelect={onSelect} />
        </>
      }
    >
      {onClose ? (
        <button className="focus-back" onClick={onClose}>
          ← all neighbours
        </button>
      ) : null}
      <div className="graph-hint">
        {edges.length} {edges.length === 1 ? 'edge' : 'edges'} between {nodeName(index, centerId)} and {nodeName(index, otherId)}
        {onClose ? ' · Esc or ← to go back' : ''}
      </div>
    </Canvas>
  );
}

function Pager({ side, page, onChange }: { side: Side; page: Page<Neighbour>; onChange: (page: number) => void }) {
  return (
    <div className={`pager ${side}`}>
      <button disabled={page.page === 0} onClick={() => onChange(page.page - 1)}>
        ‹
      </button>
      <span>
        {page.from}–{page.to} of {page.total} · page {page.page + 1}/{page.pages}
      </span>
      <button disabled={page.page === page.pages - 1} onClick={() => onChange(page.page + 1)}>
        ›
      </button>
    </div>
  );
}

function arrowOf(state: DisplayState): string {
  return `url(#arrow-${state})`;
}

/** The line from the center to a neighbour: plain, with one caption, or with a count badge. */
function Connector({ neighbour, center, at, onSelect, onFocus }: {
  neighbour: Neighbour;
  center: Placed;
  at: Placed;
  onSelect: Select;
  onFocus: Select;
}) {
  const { edges, node, side } = neighbour;
  const start = anchor(center, at, 4);
  const end = anchor(at, center, 4);
  const x = (start.x + end.x) / 2;
  const y = (start.y + end.y) / 2;

  const [edge] = edges;
  if (!edge) {
    return (
      <g className="edge from-event">
        <line
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          markerEnd={side === 'right' ? arrowOf('unmarked') : undefined}
          markerStart={side === 'left' ? arrowOf('unmarked') : undefined}
        />
      </g>
    );
  }
  if (edges.length === 1) {
    return (
      <g className={`edge state-${edge.displayState}`} onClick={() => onSelect(edge.id)}>
        <title>{`${stateLabel(edge)} · click to open the edge`}</title>
        <Line edges={edges} centerId={center.node.id} from={center} to={at} />
        <text x={x} y={y - 6} className="edge-label">
          {STATE_GLYPH[edge.displayState]} {edge.caption}
        </text>
      </g>
    );
  }
  const label = `×${edges.length}`;
  const width = 22 + label.length * 7;
  return (
    <g className={`edge bundle state-${bestState(edges)}`}>
      <Line edges={edges} centerId={center.node.id} from={center} to={at} />
      <g className="edge-badge" onClick={() => onFocus(node.id)} role="button">
        <title>{`${edges.length} edges — click to see them all`}</title>
        <rect x={x - width / 2} y={y - 9} width={width} height={18} rx={9} />
        <text x={x} y={y + 4} textAnchor="middle">
          {label}
        </text>
      </g>
    </g>
  );
}

/** One line for all edges, with an arrow at every end that one of them points to. */
function Line({ edges, centerId, from, to }: { edges: EdgeView[]; centerId: string; from: Placed; to: Placed }) {
  const start = anchor(from, to, 4);
  const end = anchor(to, from, 4);
  const arrow = arrowOf(bestState(edges));
  const outgoing = edges.some((edge) => edge.bidirectional || edge.from === centerId);
  const incoming = edges.some((edge) => edge.bidirectional || edge.to === centerId);
  return (
    <line
      x1={start.x}
      y1={start.y}
      x2={end.x}
      y2={end.y}
      markerEnd={outgoing ? arrow : undefined}
      markerStart={incoming ? arrow : undefined}
    />
  );
}

function EdgeCard({ card, x, y, onSelect }: { card: Card; x: number; y: number; onSelect: Select }) {
  return (
    <g className="edge-card" transform={`translate(${x}, ${y})`}>
      <rect width={card.width} height={card.height} rx={12} />
      {card.rows.map(({ edge, glyph, lines, meta, top, height }) => (
        <g key={edge.id} className={`state-${edge.displayState}`} onClick={() => onSelect(edge.id)}>
          <title>click to open the edge</title>
          <rect x={0} y={top - 4} width={card.width} height={height + 6} className="card-hit" />
          <text x={CARD_PAD} y={top + CARD_FONT} className="card-caption">
            {glyph}
          </text>
          {lines.map((text, line) => (
            <text key={line} x={CARD_PAD + CARD_ARROW} y={top + CARD_FONT + line * CARD_LINE} className="card-caption">
              {text}
            </text>
          ))}
          <text x={CARD_PAD + CARD_ARROW} y={top + CARD_FONT + lines.length * CARD_LINE} className="card-meta">
            {meta}
          </text>
        </g>
      ))}
    </g>
  );
}

function Node({ box, isCenter = false, onSelect }: { box: Placed; isCenter?: boolean; onSelect: Select }) {
  const { node, x, y, width, height, lines } = box;
  const { line, padY } = NODE_TEXT[node.kind];
  return (
    <g
      className={`node ${node.kind} ${isCenter ? 'center' : ''}`}
      transform={`translate(${x - width / 2}, ${y - height / 2})`}
      onClick={() => onSelect(node.id)}
    >
      <rect width={width} height={height} rx={node.kind === 'event' ? 8 : 16} />
      {lines.map((text, row) => (
        <text
          key={row}
          x={width / 2}
          y={padY / 2 + (row + 0.72) * line}
          textAnchor="middle"
          className={`node-label ${node.kind === 'event' && row === 0 ? 'date' : ''}`}
        >
          {text}
        </text>
      ))}
    </g>
  );
}

/** The drawing with its arrows and the legend. What is not SVG is laid over it. */
function Canvas({ width, height, drawing, children }: { width: number; height: number; drawing: ReactNode; children: ReactNode }) {
  return (
    <div className="graph-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="graph"
        style={{ height: 'auto', aspectRatio: `${width} / ${height}` }}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          {DISPLAY_STATES.map((state) => (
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
        {drawing}
      </svg>
      <div className="graph-legend">
        {DISPLAY_STATES.map((state) => (
          <span key={state} className={`state-${state}`}>
            {STATE_GLYPH[state]} {state}
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}
