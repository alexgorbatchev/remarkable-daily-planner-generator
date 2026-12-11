import {
  layered,
  type LayoutEngine,
  type LayoutModel,
  type LayoutModelNode,
  type Point,
} from "@mermaid-js/core/layout";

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

function placeLabel(
  model: LayoutModel,
  id: string,
  labels: Map<string, LayoutModelNode>,
  a: Point,
  b: Point,
): Point | undefined {
  const current = labels.get(id)!;
  const { width, height } = current;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = (a.y - b.y) / length;
  const ny = (b.x - a.x) / length;
  const signed = (current.x - a.x) * nx + (current.y - a.y) * ny;
  const radius = (Math.abs(nx) * width + Math.abs(ny) * height) / 2;
  const side = signed < 0 ? -1 : 1;
  const candidates: Point[] = [];
  if (Math.abs(signed) >= radius + 4 && Math.abs(signed) <= radius + 18)
    candidates.push({ x: current.x, y: current.y });
  for (const sign of [side, -side]) {
    const offset = (radius + 8) * sign;
    candidates.push({ x: (a.x + b.x) / 2 + nx * offset, y: (a.y + b.y) / 2 + ny * offset });
  }
  return candidates.find((point) => {
    const box = { ...point, width, height };
    if (box.x < width / 2 || model.width - box.x < width / 2 || box.y < height / 2 || model.height - box.y < height / 2)
      return false;
    for (const node of model.nodes.values()) if (overlaps(box, node)) return false;
    for (const [otherId, label] of labels) if (otherId !== id && overlaps(box, label)) return false;
    for (const [otherId, { points }] of model.edges) {
      if (otherId !== id && points.some((p, i) => i > 0 && touchesBox(points[i - 1]!, p, box))) return false;
    }
    return true;
  });
}

export const layoutMermaidFlowchart: LayoutEngine = (graph, context) => {
  const model = layered(graph, context);
  if (graph.groups.length || graph.grid) return model;
  const labels = new Map<string, LayoutModelNode>();
  for (const edge of graph.edges) {
    const at = model.edges.get(edge.id)?.label;
    if (edge.label && at) labels.set(edge.id, { ...at, ...edge.label });
  }
  for (const edge of graph.edges) {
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
    if (
      [...model.nodes].some(([id, box]) => id !== edge.source && id !== edge.target && touchesBox(a, b, box)) ||
      [...labels].some(([id, box]) => id !== edge.id && touchesBox(a, b, box)) ||
      [...model.edges].some(([id, other]) => id !== edge.id && crossesEdge(a, b, other.points))
    )
      continue;
    if (edge.label && route.label) {
      const label = placeLabel(model, edge.id, labels, a, b);
      if (!label) continue;
      route.label = label;
      labels.set(edge.id, { ...label, ...edge.label });
    }
    route.points = [a, b];
    route.curve = "linear";
  }
  return model;
};
