import {
  layered,
  type LayoutEngine,
  type LayoutGraph,
  type LayoutModel,
  type LayoutModelNode,
  type Point,
  type RoutePoint,
} from "@mermaid-js/core/layout";
import { streamWriter } from "@mermaid-js/core/svg";
import { routePath } from "@mermaid-js/shared/svg/route";
import { pointsOnPath } from "points-on-path";
import { SeededRng } from "./SeededRng.ts";

// A stroke can meet a box only if their projections overlap on both page axes
// and on the perpendicular to the stroke. Boxes are centred in Mermaid's model.
function touchesBox(a: Point, b: Point, box: LayoutModelNode): boolean {
  const rx = box.width / 2 + 4;
  const ry = box.height / 2 + 4;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return (
    Math.min(a.x, b.x) <= box.x + rx &&
    Math.max(a.x, b.x) >= box.x - rx &&
    Math.min(a.y, b.y) <= box.y + ry &&
    Math.max(a.y, b.y) >= box.y - ry &&
    Math.abs(dx * (box.y - a.y) - dy * (box.x - a.x)) <= Math.abs(dx) * ry + Math.abs(dy) * rx
  );
}

function overlaps(a: LayoutModelNode, b: LayoutModelNode): boolean {
  return Math.abs(a.x - b.x) < (a.width + b.width) / 2 + 4 && Math.abs(a.y - b.y) < (a.height + b.height) / 2 + 4;
}

function cross(a: Point, b: Point, p: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// Shared ends are intentional. An interior crossing would introduce ambiguity.
function crossesEdge(a: Point, b: Point, points: readonly Point[]): boolean {
  return points.some((end, i) => {
    const start = points[i - 1];
    return start && cross(a, b, start) * cross(a, b, end) < 0 && cross(start, end, a) * cross(start, end, b) < 0;
  });
}

function cityBlock(a: Point, b: Point): number {
  return Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
}

// Sweep from the facing slope and arrive square to the target.
function decisionSweep(
  source: LayoutModelNode,
  end: RoutePoint,
  direction: LayoutModel["direction"],
  fraction: number,
  sourceId: string,
): RoutePoint[] | undefined {
  const vertical = direction === "TB" || direction === "BT";
  const forward = direction === "TB" || direction === "LR" ? 1 : -1;
  const across = vertical ? end.x - source.x : end.y - source.y;
  const along = vertical ? end.y - source.y : end.x - source.x;
  const halfWidth = (vertical ? source.width : source.height) / 2;
  // When a wide decision overhangs its target, leave along the flow. Give the stroke
  // some bow even when the action happens to line up exactly with the side midpoint.
  const inward = Math.abs(across) - fraction * halfWidth < 8;
  const portFraction = inward ? Math.max(fraction, Math.min(0.7, (Math.abs(across) + 12) / halfWidth)) : fraction;
  const sideRadius = halfWidth * portFraction;
  const forwardRadius = ((vertical ? source.height : source.width) * (1 - portFraction)) / 2;
  if (forward * along <= forwardRadius) return undefined;
  const sideOffset = Math.sign(across) * sideRadius;
  const start: RoutePoint = {
    x: source.x + (vertical ? sideOffset : forward * forwardRadius),
    y: source.y + (vertical ? forward * forwardRadius : sideOffset),
    axis: vertical ? "h" : "v",
  };
  // Take one branch along the flow before swinging out. Vary that side between
  // decisions while keeping the gesture stable when the page is regenerated.
  const side = Bun.hash.crc32(sourceId) & 1 ? -1 : 1;
  const followsFlow = Math.sign(across) === side;
  if (inward || followsFlow) {
    // Spread a broad S across the run. On an almost axial branch, finish the bend
    // sooner so the small sideways movement is visible at notebook scale.
    const aspect = Math.abs(Math.abs(across) - sideRadius) / (forward * along - forwardRadius);
    const reach = Math.min(1, 0.36 + 1.6 * aspect) * (followsFlow ? 1 : 0.65);
    const release = {
      x: vertical ? end.x : start.x + (end.x - start.x) * reach,
      y: vertical ? start.y + (end.y - start.y) * reach : end.y,
      axis: end.axis,
    };
    return reach < 1 ? [{ ...start, axis: end.axis }, release, end] : [{ ...start, axis: end.axis }, end];
  }
  const corner = { x: vertical ? end.x : start.x, y: vertical ? start.y : end.y, axis: start.axis };
  return [start, corner, end];
}

function decisionBranches(graph: LayoutGraph, model: LayoutModel) {
  const diamonds = new Set(graph.nodes.filter((node) => node.shape === "diam").map((node) => node.id));
  const lateral = model.direction === "TB" || model.direction === "BT" ? "x" : "y";
  const branches = new Map<string, { index: number; distance: number }[]>();
  for (const [index, edge] of graph.edges.entries()) {
    if (!diamonds.has(edge.source)) continue;
    const port = model.edges.get(edge.id)?.points.at(-1);
    if (!port) continue;
    const source = model.nodes.get(edge.source)!;
    const distance = port[lateral] - source[lateral];
    if (Math.abs(distance) < 0.5) continue;
    const side = edge.source + (distance < 0 ? ":negative" : ":positive");
    const siblings = branches.get(side) ?? [];
    siblings.push({ index, distance: Math.abs(distance) });
    branches.set(side, siblings);
  }
  const edges = [...graph.edges];
  const fractions = new Map<string, number>();
  for (const siblings of branches.values()) {
    // Move the outermost route first, clearing its old track before the inner strokes are checked.
    const outerFirst = [...siblings];
    outerFirst.sort((a, b) => b.distance - a.distance);
    outerFirst.forEach(({ index }, rank) => {
      const edge = graph.edges[index]!;
      edges[siblings[rank]!.index] = edge;
      const fraction =
        siblings.length === 1
          ? new SeededRng(Bun.hash.crc32(edge.id)).uniform(0.455, 0.545)
          : 0.65 - (0.3 * rank) / (siblings.length - 1);
      fractions.set(edge.id, fraction);
    });
  }
  return { edges, fractions };
}

function pathTouchesBox(points: readonly Point[], box: LayoutModelNode): boolean {
  return points.some((p, i) => i > 0 && touchesBox(points[i - 1]!, p, box));
}

function labelAnchor(path: readonly Point[]): { x: number; y: number; nx: number; ny: number } | undefined {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (length > 0 && remaining <= length) {
      const a = path[i]!;
      const b = path[i + 1]!;
      const dx = (b.x - a.x) / length;
      const dy = (b.y - a.y) / length;
      return { x: a.x + dx * remaining, y: a.y + dy * remaining, nx: -dy, ny: dx };
    }
    remaining -= length;
  }
  return undefined;
}

function placeLabel(
  model: LayoutModel,
  id: string,
  labels: Map<string, LayoutModelNode>,
  paths: ReadonlyMap<string, readonly Point[]>,
  path: readonly Point[],
): Point | undefined {
  const anchor = labelAnchor(path);
  if (!anchor) return undefined;
  const { x, y, nx, ny } = anchor;
  const current = labels.get(id)!;
  const { width, height } = current;
  const signed = (current.x - x) * nx + (current.y - y) * ny;
  const radius = (Math.abs(nx) * width + Math.abs(ny) * height) / 2;
  const side = signed < 0 ? -1 : 1;
  const candidates: Point[] = [];
  if (Math.abs(signed) >= radius + 4 && Math.abs(signed) <= radius + 18)
    candidates.push({ x: current.x, y: current.y });
  for (const sign of [side, -side]) {
    const offset = (radius + 8) * sign;
    candidates.push({ x: x + nx * offset, y: y + ny * offset });
  }
  // A wide decision can crowd the halfway point. Slide the label along the stroke.
  if (path.length > 2) {
    const shift = (Math.abs(ny) * width + Math.abs(nx) * height) / 2;
    for (const point of candidates.slice(-2)) candidates.push({ x: point.x + ny * shift, y: point.y - nx * shift });
  }
  return candidates.find((point) => {
    const box = { ...point, width, height };
    if (box.x < width / 2 || model.width - box.x < width / 2 || box.y < height / 2 || model.height - box.y < height / 2)
      return false;
    for (const node of model.nodes.values()) if (overlaps(box, node)) return false;
    for (const [otherId, label] of labels) if (otherId !== id && overlaps(box, label)) return false;
    if (pathTouchesBox(path, box)) return false;
    for (const [otherId, other] of paths) if (otherId !== id && pathTouchesBox(other, box)) return false;
    return true;
  });
}

export const layoutMermaidFlowchart: LayoutEngine = (graph, context) => {
  const model = layered(graph, context);
  if (graph.groups.length || graph.grid) return model;
  const labels = new Map<string, LayoutModelNode>();
  const paths = new Map<string, readonly Point[]>(Array.from(model.edges, ([id, route]) => [id, route.points]));
  const { edges, fractions } = decisionBranches(graph, model);
  for (const edge of graph.edges) {
    const at = model.edges.get(edge.id)?.label;
    if (edge.label && at) labels.set(edge.id, { ...at, ...edge.label });
  }
  for (const edge of edges) {
    const route = model.edges.get(edge.id);
    if (
      !route ||
      route.points.length < 2 ||
      route.points.length > 6 ||
      edge.source === edge.target ||
      edge.minLen !== 1 ||
      edge.ports ||
      edge.sides ||
      edge.startLabel ||
      edge.endLabel
    )
      continue;
    if (
      graph.edges.some(
        (other) =>
          other !== edge &&
          ((other.source === edge.source && other.target === edge.target) ||
            (other.source === edge.target && other.target === edge.source)),
      )
    )
      continue;
    const a = route.points[0]!;
    const b = route.points.at(-1)!;
    const direct = cityBlock(a, b);
    // A reversal is a detour, including a feedback path running beside the graph.
    const travelled = route.points.reduce((sum, p, i) => (i ? sum + cityBlock(p, route.points[i - 1]!) : sum), 0);
    if (!direct || travelled > direct + 0.01) continue;
    const source = model.nodes.get(edge.source)!;
    const fraction = fractions.get(edge.id);
    const sweep = fraction === undefined ? undefined : decisionSweep(source, b, model.direction, fraction, edge.source);
    const points = sweep ?? [a, b];
    let path: Point[] = points;
    if (sweep) {
      const head = graph.headRoom ?? 0;
      const { d } = routePath(
        streamWriter(),
        sweep,
        "curved",
        edge.heads?.source ? head : 0,
        edge.heads?.target === false ? 0 : head,
      );
      path = [sweep[0]!, ...pointsOnPath(d, 0.4)[0]!.map(([x, y]) => ({ x, y })), b];
    }
    if (
      [...model.nodes].some(([id, box]) => id !== edge.source && id !== edge.target && pathTouchesBox(path, box)) ||
      [...labels].some(([id, box]) => id !== edge.id && pathTouchesBox(path, box)) ||
      [...paths].some(
        ([id, other]) => id !== edge.id && path.some((p, i) => i > 0 && crossesEdge(path[i - 1]!, p, other)),
      )
    )
      continue;
    if (edge.label && route.label) {
      const label = placeLabel(model, edge.id, labels, paths, path);
      if (!label) continue;
      route.label = label;
      labels.set(edge.id, { ...label, ...edge.label });
    }
    paths.set(edge.id, path);
    route.points = points;
    route.curve = sweep ? "curved" : "linear";
  }
  return model;
};
