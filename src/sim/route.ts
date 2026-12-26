import type { ArenaDef, Rect } from '../config/arenas';
import { insideMargin } from './rules';
import type { Vec2 } from './math';

/** Room a driver leaves between its flank and a block. */
const CLEARANCE = 0.3;

interface Graph { nodes: Vec2[]; edges: number[][] }
const graphs = new Map<string, Graph>();

/** Does the straight line from a to b pass through a block grown by `pad`? */
function crosses(r: Rect, pad: number, a: Vec2, b: Vec2): boolean {
  let from = 0;
  let to = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, r.x - r.hx - pad, r.x + r.hx + pad],
    [a.z, b.z - a.z, r.z - r.hz - pad, r.z + r.hz + pad],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const t = [(lo - p) / d, (hi - p) / d];
    from = Math.max(from, Math.min(t[0]!, t[1]!));
    to = Math.min(to, Math.max(t[0]!, t[1]!));
  }
  return to - from > 1e-6;
}

/** How far outside a block a point is, measured square to its sides. Negative inside. */
const outside = (r: Rect, p: Vec2) => Math.max(Math.abs(p.x - r.x) - r.hx, Math.abs(p.z - r.z) - r.hz);

/** A clear run between two points. An end that already hugs a block only has to stay as far off it as it is. */
function open(blocks: Rect[], pad: number, a: Vec2, b: Vec2): boolean {
  return blocks.every((r) => !crosses(r, Math.max(0, Math.min(pad, outside(r, a) - 0.02, outside(r, b) - 0.02)), a, b));
}

const length = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

/** The corners a machine of this width can turn round, and which of them see each other. */
function graphOf(arena: ArenaDef, pad: number): Graph {
  const key = `${arena.id} ${pad.toFixed(2)}`;
  let g = graphs.get(key);
  if (g) return g;
  const nodes = arena.blocks.flatMap((r) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) => ({
    x: r.x + sx! * (r.hx + pad + 0.05), z: r.z + sz! * (r.hz + pad + 0.05),
  }))).filter((n) => insideMargin(n, arena.scale) > pad && arena.blocks.every((r) => outside(r, n) > pad));
  const edges = nodes.map((a, i) => nodes.map((b, j) => (i !== j && open(arena.blocks, pad, a, b) ? length(a, b) : Infinity)));
  graphs.set(key, (g = { nodes, edges }));
  return g;
}

/** This close to a corner counts as being there. */
const REACHED = 0.6;

/**
 * Where to head for next to reach `to` round the blocks. Returns `to` itself when nothing is in the way, or nothing helps.
 * `last` is the corner it named before, or null if it was heading straight there. It is given up less easily than a
 * new one is chosen, so a driver slightly off its line does not turn back.
 */
export function wayTo(arena: ArenaDef, from: Vec2, to: Vec2, halfWidth: number, last: Vec2 | null = null): Vec2 {
  const pad = halfWidth + CLEARANCE;
  const { blocks } = arena;
  if (!blocks.length || open(blocks, last ? pad : halfWidth, from, to)) return to;
  const { nodes, edges } = graphOf(arena, pad);
  // Shortest way from each corner to the goal.
  const straight = nodes.map((n) => open(blocks, pad, n, to));
  const cost = nodes.map((n, i) => (straight[i] ? length(n, to) : Infinity));
  const done = nodes.map(() => false);
  for (;;) {
    let at = -1;
    cost.forEach((c, i) => { if (!done[i] && c < Infinity && (at < 0 || c < cost[at]!)) at = i; });
    if (at < 0) break;
    done[at] = true;
    nodes.forEach((_, i) => { cost[i] = Math.min(cost[i]!, cost[at]! + edges[at]![i]!); });
  }
  const here = nodes.findIndex((n) => length(from, n) < REACHED);
  if (here >= 0 && straight[here]) return to;
  let best = to;
  let least = Infinity;
  nodes.forEach((n, i) => {
    if (i === here) return;
    // From a corner, on to any it can see.
    const seen = (here >= 0 && edges[here]![i]! < Infinity) || open(blocks, n === last ? halfWidth * 0.7 : pad, from, n);
    // Two ways may be as good as each other. Staying with the last choice keeps it from dithering.
    const total = cost[i]! + length(from, n) - (n === last ? 1.5 : 0);
    if (seen && total < least) [least, best] = [total, n];
  });
  return best;
}
