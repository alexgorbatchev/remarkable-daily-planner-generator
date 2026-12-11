import {
  layered,
  pxProfile,
  type LayoutEngine,
  type LayoutGraph,
  type LayoutModel,
  type LayoutModelNode,
  type Point,
  type RoutePoint,
} from "@mermaid-js/core/layout";
import { streamWriter } from "@mermaid-js/core/svg";
import { DEFAULT_CURVE, routePath } from "@mermaid-js/shared/svg/route";
import { pointsOnPath } from "points-on-path";
import { SeededRng } from "./SeededRng.ts";

// A stroke can meet a box only if their projections overlap on both page axes
// and on the perpendicular to the stroke. Boxes are centred in Mermaid's model.
function touchesBox(a: Point, b: Point, box: LayoutModelNode, margin = 4): boolean {
  const rx = box.width / 2 + margin;
  const ry = box.height / 2 + margin;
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

// A quadratic has one bend. Its control point sets the sweep without reversing the turn.
function decisionSweep(
  source: LayoutModelNode,
  end: RoutePoint,
  direction: LayoutModel["direction"],
  fraction: number,
  sourceId: string,
  markerRoom: number,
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
  const broadSide = Bun.hash.crc32(sourceId) & 1 ? 1 : -1;
  const broad = Math.sign(across) === broadSide;
  // The shallow stroke aims toward its box. The broader stroke swings past it,
  // or bows out from under the diamond when the box is tucked beneath it.
  const [sideways, advance] = !broad ? [1, 0.245] : inward ? [-0.25, 0.72] : [1.25, 0.1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return quadraticSweep(
    start,
    {
      x: start.x + dx * (vertical ? sideways : advance),
      y: start.y + dy * (vertical ? advance : sideways),
    },
    end,
    markerRoom,
  );
}

function quadraticSweep(start: RoutePoint, control: Point, end: RoutePoint, markerRoom: number): RoutePoint[] {
  const curve = streamWriter().path().moveTo(start.x, start.y).quadTo(control.x, control.y, end.x, end.y).done();
  // Mermaid trims the first and last segments to make room for its arrowheads.
  const interior = pointsOnPath(curve, 0.12)[0]!.filter(
    ([x, y]) => Math.hypot(x - start.x, y - start.y) > markerRoom && Math.hypot(x - end.x, y - end.y) > markerRoom,
  );
  return [start, ...interior.map(([x, y]) => ({ x, y, axis: end.axis })), end];
}

// A parallel route uses its own lane between the facing sides of the two boxes.
// The original bend tells us which way to bow without swapping the arrows.
function parallelSweep(points: RoutePoint[], direction: LayoutModel["direction"], markerRoom: number) {
  const start = points[0]!,
    end = points.at(-1)!;
  const vertical = direction === "TB" || direction === "BT";
  const along = vertical ? "y" : "x";
  const across = vertical ? "x" : "y";
  const run = end[along] - start[along];
  if (points[1]![across] !== start[across] || points.at(-2)![across] !== end[across]) return;
  if (!run || points.some((p, i) => i > 0 && (p[along] - points[i - 1]![along]) * run < 0)) return;
  // Only replace a detour on one side of both ports. Straight lanes need no bend.
  const offsets = points.map((p) => p[across]);
  const low = Math.min(start[across], end[across]) - Math.min(...offsets);
  const high = Math.max(...offsets) - Math.max(start[across], end[across]);
  const bendsLow = low > 0;
  const bendsHigh = high > 0;
  if (bendsLow === bendsHigh) return;
  // Give the two strokes different depths and place their widest points at different points along the route.
  const bow = bendsHigh ? Math.min(high * 0.94, Math.abs(run) * 0.28) : -Math.min(low * 0.42, Math.abs(run) * 0.18);
  const t = bendsHigh ? 0.63 : 0.32;
  const control = { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) };
  control[across] += 2 * bow;
  return quadraticSweep(start, control, end, markerRoom);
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

function pathTouchesBox(points: readonly Point[], box: LayoutModelNode, margin = 4): boolean {
  return points.some((p, i) => i > 0 && touchesBox(points[i - 1]!, p, box, margin));
}

export function labelAnchor(
  path: readonly Point[],
  fraction: number,
): { x: number; y: number; nx: number; ny: number } | undefined {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * fraction;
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

// At the height of the label, find the nearest neighbouring vertical shaft.
// This also pairs arrows in separate columns that share neither endpoint.
function outsideSide(at: Point, paths: ReadonlyMap<string, readonly Point[]>, id: string, fallback: number) {
  let nearest = Infinity;
  let side = fallback;
  for (const [otherId, points] of paths) {
    if (otherId === id) continue;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      const dy = b.y - a.y;
      if (!dy || Math.abs(dy) < Math.abs(b.x - a.x)) continue;
      const t = (at.y - a.y) / dy;
      if (t < 0 || t > 1) continue;
      const dx = at.x - (a.x + t * (b.x - a.x));
      if (dx && Math.abs(dx) < nearest) {
        nearest = Math.abs(dx);
        side = Math.sign(dx);
      }
    }
  }
  return side;
}

function placeLabel(
  model: LayoutModel,
  id: string,
  labels: Map<string, LayoutModelNode>,
  paths: ReadonlyMap<string, readonly Point[]>,
  path: readonly Point[],
  clearance: number,
): Point | undefined {
  const label = labels.get(id)!;
  const patch = pxProfile.builder.labelPatch;
  const width = Math.max(1, label.width - patch.x);
  const height = Math.max(1, label.height - patch.y);
  const start = path[0]!,
    end = path.at(-1)!;
  const anchors = [0.5, 0.63, 0.37, 0.75, 0.25].map((fraction) => labelAnchor(path, fraction));
  // Try other positions along the same side before crossing over a shaft.
  for (const preference of [1, -1]) {
    for (const anchor of anchors) {
      if (!anchor) continue;
      const { nx, ny } = anchor;
      const side =
        Math.abs(ny) >= Math.abs(nx)
          ? -Math.sign(ny)
          : Math.sign(nx) * outsideSide(anchor, paths, id, Math.sign(end.x - start.x) || 1);
      const radius = (Math.abs(nx) * width + Math.abs(ny) * height) / 2;
      const offset = (radius + clearance) * side * preference;
      const box = { x: anchor.x + nx * offset, y: anchor.y + ny * offset, width, height };
      // A short word can use the margin. A long caption should not double the drawing width.
      const overhang = Math.max(
        width / 2 - box.x,
        box.x + width / 2 - model.width,
        height / 2 - box.y,
        box.y + height / 2 - model.height,
      );
      if (overhang > label.height * 2) continue;
      if ([...model.nodes.values()].some((node) => overlaps(box, node))) continue;
      if ([...labels].some(([otherId, other]) => otherId !== id && overlaps(box, other))) continue;
      if (pathTouchesBox(path, box, 1)) continue;
      if ([...paths].some(([otherId, other]) => otherId !== id && pathTouchesBox(other, box))) continue;
      return { x: box.x, y: box.y };
    }
  }
  return undefined;
}

// Keep the full label in the viewBox when it uses the outside of an edge column.
function fitLabels(model: LayoutModel, labels: Map<string, LayoutModelNode>) {
  let left = 0,
    top = 0,
    right = model.width,
    bottom = model.height;
  for (const { x, y, width, height } of labels.values()) {
    left = Math.min(left, x - width / 2);
    right = Math.max(right, x + width / 2);
    top = Math.min(top, y - height / 2);
    bottom = Math.max(bottom, y + height / 2);
  }
  model.width = right - left;
  model.height = bottom - top;
  if (!left && !top) return;
  const points = new Set<Point>(model.nodes.values());
  for (const route of model.edges.values()) {
    for (const p of route.points) points.add(p);
    for (const p of [route.label, route.startLabel, route.endLabel]) if (p) points.add(p);
  }
  for (const point of points) {
    point.x -= left;
    point.y -= top;
  }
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
  const unplaced = new Set(labels.keys());
  function positionLabel(id: string, path: readonly Point[], clearance: number): boolean {
    const point = placeLabel(model, id, labels, paths, path, clearance);
    if (!point) return false;
    model.edges.get(id)!.label = point;
    Object.assign(labels.get(id)!, point);
    unplaced.delete(id);
    return true;
  }
  for (const edge of edges) {
    const route = model.edges.get(edge.id);
    if (
      !route ||
      route.points.length < 2 ||
      edge.source === edge.target ||
      edge.minLen !== 1 ||
      edge.ports ||
      edge.sides ||
      edge.startLabel ||
      edge.endLabel
    )
      continue;
    const hasParallel = graph.edges.some(
      (other) =>
        other !== edge &&
        ((other.source === edge.source && other.target === edge.target) ||
          (other.source === edge.target && other.target === edge.source)),
    );
    const a = route.points[0]!;
    const b = route.points.at(-1)!;
    let path: RoutePoint[];
    if (hasParallel) {
      const sweep = parallelSweep(route.points, model.direction, graph.headRoom ?? 0);
      if (!sweep) continue;
      path = sweep;
    } else {
      if (route.points.length > 6) continue;
      const direct = cityBlock(a, b);
      // A reversal is a detour, including a feedback path running beside the graph.
      const travelled = route.points.reduce((sum, p, i) => (i ? sum + cityBlock(p, route.points[i - 1]!) : sum), 0);
      if (!direct || travelled > direct + 0.01) continue;
      const source = model.nodes.get(edge.source)!;
      const fraction = fractions.get(edge.id);
      const sweep =
        fraction === undefined
          ? undefined
          : decisionSweep(source, b, model.direction, fraction, edge.source, graph.headRoom ?? 0);
      path = sweep ?? [a, b];
    }
    if (
      [...model.nodes].some(([id, box]) => id !== edge.source && id !== edge.target && pathTouchesBox(path, box)) ||
      [...labels].some(([id, box]) => id !== edge.id && pathTouchesBox(path, box)) ||
      [...paths].some(
        ([id, other]) => id !== edge.id && path.some((p, i) => i > 0 && crossesEdge(path[i - 1]!, p, other)),
      )
    )
      continue;
    if (unplaced.has(edge.id) && !positionLabel(edge.id, path, 3)) continue;
    paths.set(edge.id, path);
    route.points = path;
    route.curve = "linear";
  }
  // Obstructed detours keep their routed shafts. Position their words
  // against the rounded paths that will actually be drawn.
  for (const id of unplaced) {
    const route = model.edges.get(id)!;
    if (route.points.length < 2) continue;
    const { d } = routePath(streamWriter(), route.points, route.curve ?? DEFAULT_CURVE, 0, 0, route.radius);
    const points = pointsOnPath(d, 0.12)[0];
    if (points)
      paths.set(
        id,
        points.map(([x, y]) => ({ x, y })),
      );
  }
  // A sketched return around a rounded corner can drift a little farther than a direct stroke.
  for (const id of unplaced) positionLabel(id, paths.get(id)!, 5);
  fitLabels(model, labels);
  return model;
};
