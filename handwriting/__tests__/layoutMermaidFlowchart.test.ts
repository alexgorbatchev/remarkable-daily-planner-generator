import {
  boxCrossings,
  countCrossings,
  layered,
  pxProfile,
  validateLayout,
  type Dir,
  type LayoutGraph,
} from "@mermaid-js/core/layout";
import { streamWriter } from "@mermaid-js/core/svg";
import { routePath } from "@mermaid-js/shared/svg/route";
import { expect, test } from "bun:test";
import { pointsOnPath } from "points-on-path";
import { layoutMermaidFlowchart } from "../layoutMermaidFlowchart.ts";

function graph(pairs: readonly string[], direction: Dir = "TB"): LayoutGraph {
  const edges = pairs.map((pair) => {
    const [source, target] = pair.split("-");
    return { id: pair, source: source!, target: target!, minLen: 1 };
  });
  const ids = new Set(edges.flatMap((e) => [e.source, e.target]));
  return {
    direction,
    routing: "stepped",
    groups: [],
    edges,
    nodes: [...ids].map((id) => ({ id, width: 60, height: 40 })),
    spacing: { rank: 60, node: 50, edge: 20 },
  };
}

for (const direction of ["TB", "BT", "LR", "RL"] as const) {
  test(`open labelled branches run directly between their ports in ${direction}`, () => {
    const input = graph(["A-B", "A-C"], direction);
    for (const edge of input.edges) edge.label = { width: 28, height: 18 };
    const original = layered(input);
    const output = layoutMermaidFlowchart(input);
    expect(validateLayout(input, output)).toEqual([]);
    expect(boxCrossings(input, output)).toEqual([]);
    for (const { id, label } of input.edges) {
      const route = output.edges.get(id)!;
      const initial = original.edges.get(id)!;
      expect(route.points).toEqual([initial.points[0]!, initial.points.at(-1)!]);
      const a = route.points[0]!,
        b = route.points[1]!;
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = (a.y - b.y) / span,
        ny = (b.x - a.x) / span;
      const normalDistance = Math.abs((route.label!.x - a.x) * nx + (route.label!.y - a.y) * ny);
      const patch = pxProfile.builder.labelPatch;
      const textExtent = (Math.abs(nx) * (label!.width - patch.x) + Math.abs(ny) * (label!.height - patch.y)) / 2;
      expect(normalDistance - textExtent).toBeGreaterThan(1);
      expect(normalDistance - textExtent).toBeLessThan(8);
    }
  });
}

test("keeps the measured route when obstacles, a loop, or overlapping parallel edges require it", () => {
  const input = graph(["A-B", "B-C", "A-C", "C-C"]);
  input.edges.push({ id: "parallel", source: "A", target: "B", minLen: 1 });
  const baseline = layered(input);
  const result = layoutMermaidFlowchart(input);
  for (const id of ["A-C", "C-C", "A-B", "parallel"]) expect(result.edges.get(id)).toEqual(baseline.edges.get(id));
  expect(boxCrossings(input, result)).toEqual(boxCrossings(input, baseline));
});

test("a decision can fan out around an intervening action while its centre branch stays straight", () => {
  const input = graph(["A-B", "A-C", "B-D", "A-D"]);
  input.nodes[0]!.shape = "diam";
  const baseline = layered(input);
  const result = layoutMermaidFlowchart(input);
  expect(result.edges.get("A-D")).toEqual(baseline.edges.get("A-D"));
  const centre = result.nodes.get("A")!.x;
  expect(result.edges.get("A-C")!.points.every((p) => p.x === centre)).toBe(true);
  const open = result.edges.get("A-B")!;
  const start = open.points[0]!,
    end = open.points.at(-1)!;
  expect(start.x).toBeLessThan(centre);
  const { d } = routePath(streamWriter(), open.points, open.curve!, 0, 0);
  const dx = end.x - start.x,
    dy = end.y - start.y;
  const offsets = pointsOnPath(d)[0]!.map(
    ([x, y]) => Math.abs(dx * (y - start.y) - dy * (x - start.x)) / Math.hypot(dx, dy),
  );
  expect(Math.max(...offsets)).toBeGreaterThan(4);
});

test("keeps group boundary routes and a label with no clear place beside the arrow", () => {
  const nested = graph(["A-B", "B-C"]);
  nested.nodes[0]!.parent = "Team";
  nested.groups.push({ id: "Team", padding: { top: 28, left: 16, right: 16, bottom: 16 } });
  expect(layoutMermaidFlowchart(nested)).toEqual(layered(nested));
  const narrow = graph(["A-B"]);
  narrow.edges[0]!.label = { width: 240, height: 36 };
  expect(layoutMermaidFlowchart(narrow).edges.get("A-B")).toEqual(layered(narrow).edges.get("A-B"));
});

test("a shortcut never adds a crossing to a crowded fan-out", () => {
  const input = graph([
    "0-3",
    "0-4",
    "0-5",
    "0-7",
    "1-2",
    "1-6",
    "1-7",
    "2-3",
    "2-4",
    "2-7",
    "3-6",
    "4-5",
    "5-7",
    "6-7",
  ]);
  input.nodes.sort((a, b) => a.id.localeCompare(b.id));
  expect(countCrossings(layoutMermaidFlowchart(input))).toBeLessThanOrEqual(countCrossings(layered(input)));
});
