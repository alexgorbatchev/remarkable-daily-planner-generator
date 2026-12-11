import assert from "node:assert/strict";
import { DOMParser, type Document } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { pointsOnPath, type Point } from "points-on-path";
import { renderMermaidSvg } from "../renderMermaidSvg.ts";
import { sketchMermaidText } from "../sketchMermaidText.ts";

const DECISION = `flowchart TD
  A[Arrive] --> B{Gate open?}
  B -->|Yes| C[Start survey]
  B -->|No| D[Call ranger]`;

function render(source: string) {
  return new DOMParser().parseFromString(renderMermaidSvg(source), "image/svg+xml");
}

function group(document: Document, name: string, id: string) {
  const found = Array.from(document.getElementsByTagName("g")).find(
    (element) => element.getAttribute("data-id") === id && element.getAttribute("class")?.split(" ").includes(name),
  );
  assert(found);
  return found;
}

function edge(document: Document, id: string) {
  const paths = group(document, "edge", id).getElementsByTagName("path");
  const [shaft, marker] = Array.from(paths, (path) => pointsOnPath(path.getAttribute("d")!, 0.2, 0.01)[0]!);
  assert(shaft && marker);
  return { shaft, marker };
}

function nodeCentre(document: Document, id: string): Point {
  const node = group(document, "node", id);
  const [x, y] = node
    .getAttribute("transform")!
    .match(/-?[\d.]+/g)!
    .map(Number);
  assert(x !== undefined && y !== undefined);
  return [x, y];
}

function nodeBox(document: Document, id: string) {
  const [x, y] = nodeCentre(document, id);
  const rect = group(document, "node", id).getElementsByTagName("rect")[0]!;
  return { x, y, width: Number(rect.getAttribute("width")), height: Number(rect.getAttribute("height")) };
}

// Distance off the line through the two endpoints, in SVG coordinates.
function deviation([x, y]: Point, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.abs(dx * (y - a[1]) - dy * (x - a[0])) / Math.hypot(dx, dy);
}

// A single sweep can tighten or flatten, but it cannot turn back the other way into an S.
function expectSingleSweep(shaft: Point[]) {
  const headings = shaft.slice(1).map(([x, y], i) => Math.atan2(y - shaft[i]![1], x - shaft[i]![0]));
  let clockwise = 0;
  let counterclockwise = 0;
  for (const [i, heading] of headings.slice(1).entries()) {
    const delta = heading - headings[i]!;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    expect(Math.abs(turn)).toBeLessThan(Math.PI / 4);
    clockwise += Math.max(0, turn);
    counterclockwise += Math.max(0, -turn);
  }
  expect(Math.min(clockwise, counterclockwise)).toBeLessThan((5 * Math.PI) / 180);
}

// Compare gestures in their own coordinates so different box sizes or shifted
// ports alone cannot disguise two copies of the same curve.
function sidewaysProgress(shaft: Point[], forwardAxis: number, progress: number) {
  const acrossAxis = 1 - forwardAxis;
  const start = shaft[0]!,
    end = shaft.at(-1)!;
  const span = end[forwardAxis]! - start[forwardAxis]!;
  const next = shaft.findIndex((p) => (p[forwardAxis]! - start[forwardAxis]!) / span >= progress);
  const a = shaft[next - 1]!,
    b = shaft[next]!;
  const t = (start[forwardAxis]! + progress * span - a[forwardAxis]!) / (b[forwardAxis]! - a[forwardAxis]!);
  const at = a[acrossAxis]! + t * (b[acrossAxis]! - a[acrossAxis]!);
  return (at - start[acrossAxis]!) / (end[acrossAxis]! - start[acrossAxis]!);
}

// The rounded SVG backing is discarded when writing native ink. Measure the
// gap from the nearest handwritten point to a segment of the visible shaft.
function expectArrowLabel(document: Document, id: string, outward: Point) {
  const { shaft } = edge(document, id);
  const element = group(document, "edgeLabel", id).getElementsByTagName("text")[0]!;
  const fontSize = Number(document.documentElement!.getAttribute("font-size"));
  const lines = sketchMermaidText(element, fontSize, element.getAttribute("text-anchor") ?? "start", "alphabetic", 42);
  let closest = Infinity;
  let projection = 0;
  for (const { x, y } of lines.flatMap((line) => line.points)) {
    for (let i = 1; i < shaft.length; i++) {
      const [ax, ay] = shaft[i - 1]!;
      const [bx, by] = shaft[i]!;
      const dx = bx - ax,
        dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const gapX = x - (ax + t * dx),
        gapY = y - (ay + t * dy);
      const gap = Math.hypot(gapX, gapY);
      if (gap < closest) {
        closest = gap;
        projection = gapX * outward[0] + gapY * outward[1];
      }
    }
  }
  expect(projection).toBeGreaterThan(0.5);
  expect(closest).toBeGreaterThan(1);
  expect(closest).toBeLessThanOrEqual(10);
}

for (const direction of ["LR", "RL"]) {
  test(`a horizontal arrow carries its label just above the shaft in ${direction}`, () => {
    const document = render(`flowchart ${direction}\n A[Collect] -->|go ahead| B[Submit]`);
    expectArrowLabel(document, "L_A_B_0", [0, -1]);
  });
}

for (const direction of ["TD", "BT"]) {
  test(`parallel vertical arrows carry their labels on opposite outer sides in ${direction}`, () => {
    const document = render(`flowchart ${direction}\n A[Intake] -->|Read| B[File]\n C[Pickup] -->|Send| D[Lab]`);
    const side = Math.sign(nodeCentre(document, "A")[0] - nodeCentre(document, "C")[0]);
    expectArrowLabel(document, "L_A_B_0", [side, 0]);
    expectArrowLabel(document, "L_C_D_0", [-side, 0]);
  });
}

test.each([
  ["TD", 0, [-1, 0], [1, 0]],
  ["BT", 0, [-1, 0], [1, 0]],
  ["LR", 1, [0, -1], [0, -1]],
  ["RL", 1, [0, -1], [0, -1]],
] as const)(
  "the two arrows from Intake to File bow apart in single pen sweeps in %s",
  (direction, across, read, save) => {
    const document = render(`flowchart ${direction}\n A[Intake] -->|Read| B[File]\n A -->|Save| B`);
    const [readId, saveId] = ["L_A_B_0", "L_A_B_2"] as const;
    for (const [id, side] of [
      [readId, -1],
      [saveId, 1],
    ] as const) {
      const { shaft, marker } = edge(document, id);
      const start = shaft[0]!,
        end = shaft.at(-1)!;
      expectSingleSweep(shaft);
      const outerPort = Math.max(side * start[across], side * marker[0]![across]);
      expect(Math.max(...shaft.map((point) => side * point[across])) - outerPort).toBeGreaterThan(4);
      const [tip, left, right] = marker;
      assert(tip && left && right);
      expect(Math.hypot((left[0] + right[0]) / 2 - end[0], (left[1] + right[1]) / 2 - end[1])).toBeLessThan(1.5);
    }
    expectArrowLabel(document, readId, [...read]);
    expectArrowLabel(document, saveId, [...save]);
  },
);

test("each curved arrow in a round trip still points into its own destination", () => {
  const document = render("flowchart TD\n A[Intake] -->|Read| B[File]\n B -->|Return| A");
  for (const [id, from, to, label, side] of [
    ["L_A_B_0", "A", "B", "Read", -1],
    ["L_B_A_0", "B", "A", "Return", 1],
  ] as const) {
    const source = nodeBox(document, from);
    const target = nodeBox(document, to);
    const forward = Math.sign(target.y - source.y);
    const { shaft, marker } = edge(document, id);
    expectSingleSweep(shaft);
    const [tip, left, right] = marker;
    assert(tip && left && right);
    expect(shaft[0]![1]).toBeCloseTo(source.y + (forward * source.height) / 2, 1);
    expect(tip[1]).toBeCloseTo(target.y - (forward * target.height) / 2, 1);
    expect(Math.abs(tip[0] - target.x)).toBeLessThan(target.width / 2);
    expect(forward * (tip[1] - (left[1] + right[1]) / 2)).toBeGreaterThan(0);
    expect(group(document, "edgeLabel", id).textContent).toBe(label);
    expectArrowLabel(document, id, [side, 0]);
  }
});

for (const direction of ["TD", "BT", "LR", "RL"]) {
  test(`sibling decision arrows bend at different points in ${direction}`, () => {
    const source = DECISION.replace("flowchart TD", `flowchart ${direction}`);
    const document = render(source);
    const again = render(source);
    const paths = ["L_B_C_0", "L_B_D_0"].map((id) => {
      const { shaft } = edge(document, id);
      expect(edge(again, id).shaft).toEqual(shaft);
      return shaft;
    });
    const axis = Number(["TD", "BT"].includes(direction));
    const gaps = [0.15, 0.3, 0.5].map((t) =>
      Math.abs(sidewaysProgress(paths[0]!, axis, t) - sidewaysProgress(paths[1]!, axis, t)),
    );
    expect(Math.max(...gaps)).toBeGreaterThan(0.2);
  });
  test(`decision branches sweep from their facing side to each action in ${direction}`, () => {
    const document = render(DECISION.replace("flowchart TD", `flowchart ${direction}`));
    const [cx, cy] = nodeCentre(document, "B");
    const vertices = group(document, "node", "B")
      .getElementsByTagName("polygon")[0]!
      .getAttribute("points")!
      .trim()
      .split(/\s+/)
      .map((p) => p.split(",").map(Number));
    const rx = Math.max(...vertices.map((p) => p[0]!));
    const ry = Math.max(...vertices.map((p) => p[1]!));
    for (const [target, label] of Object.entries({ C: "Yes", D: "No" })) {
      const id = `L_B_${target}_0`;
      const { shaft, marker } = edge(document, id);
      const start = shaft[0]!;
      const end = shaft.at(-1)!;
      const box = nodeBox(document, target);
      const mx = cx + (Math.sign(box.x - cx) * rx) / 2;
      const my = cy + (Math.sign(box.y - cy) * ry) / 2;
      expect(Math.hypot(start[0] - mx, start[1] - my)).toBeLessThan(Math.min(rx, ry) * 0.15);
      expect(Math.max(...shaft.map((point) => deviation(point, start, end)))).toBeGreaterThan(4);
      expectSingleSweep(shaft);
      const [tip, left, right] = marker;
      assert(tip && left && right);
      const base: Point = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
      expect(Math.hypot(base[0] - end[0], base[1] - end[1])).toBeLessThan(1.5);
      const previous = shaft.at(-2)!;
      expect(deviation(tip, previous, end)).toBeLessThan(1.5);
      expect(Math.hypot(tip[0] - previous[0], tip[1] - previous[1])).toBeGreaterThan(
        Math.hypot(base[0] - previous[0], base[1] - previous[1]),
      );
      expect(Math.max(Math.abs(tip[0] - box.x) - box.width / 2, Math.abs(tip[1] - box.y) - box.height / 2)).toBeCloseTo(
        0,
        0,
      );
      expect(group(document, "edgeLabel", id).textContent).toBe(label);
      const side: Point = ["TD", "BT"].includes(direction) ? [Math.sign(box.x - cx), 0] : [0, -1];
      expectArrowLabel(document, id, side);
    }
  });
}

test("four outcomes have visibly separate curved arrows on each side of the decision", () => {
  const document = render(
    "flowchart TD\n A{Which route?} --> B[North]\n A --> C[East]\n A --> D[South]\n A --> E[West]",
  );
  const [centre] = nodeCentre(document, "A");
  const starts = ["B", "C", "D", "E"].map((target) => {
    const { shaft } = edge(document, `L_A_${target}_0`);
    const start = shaft[0]!;
    expect(Math.max(...shaft.map((point) => deviation(point, start, shaft.at(-1)!)))).toBeGreaterThan(4);
    expect(Math.sign(start[0] - centre)).toBe(Math.sign(nodeCentre(document, target)[0] - centre));
    return start;
  });
  for (const side of [-1, 1]) {
    const pair = starts.filter(([x]) => Math.sign(x - centre) === side);
    expect(pair).toHaveLength(2);
    const [a, b] = pair;
    expect(Math.hypot(a![0] - b![0], a![1] - b![1])).toBeGreaterThan(6);
  }
});

test("branches that both turn inward under a wide diamond finish their bends at different points", () => {
  const document = render("flowchart LR\n A{Which entrance will you use?} --> B[L]\n A --> C[R]");
  const [left, right] = ["L_A_B_0", "L_A_C_0"].map((id) => {
    const { shaft } = edge(document, id);
    expectSingleSweep(shaft);
    return sidewaysProgress(shaft, 0, 0.25);
  });
  expect(Math.abs(left! - right!)).toBeGreaterThan(0.2);
});

test("the long branch passes beside the intervening node", () => {
  const document = render(`${DECISION}\n  C --> E[File map]\n  B -->|Unknown| E`);
  const { shaft } = edge(document, "L_B_E_0");
  const box = nodeBox(document, "D");
  for (const y of [box.y - box.height / 2, box.y, box.y + box.height / 2]) {
    const next = shaft.findIndex((point) => point[1] >= y);
    expect(next).toBeGreaterThan(0);
    const [x0, y0] = shaft[next - 1]!;
    const [x1, y1] = shaft[next]!;
    const x = x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
    expect(Math.abs(x - box.x)).toBeGreaterThan(box.width / 2);
  }
});

test("preserves a rounded route explicitly requested by the author", () => {
  const document = render(`${DECISION}\n  linkStyle default interpolate rounded`);
  const { shaft } = edge(document, "L_B_C_0");
  const notebook = edge(render(DECISION), "L_B_C_0");
  expect(shaft).not.toEqual(notebook.shaft);
  const excursion = Math.max(...shaft.map((point) => deviation(point, shaft[0]!, shaft.at(-1)!)));
  expect(excursion).toBeGreaterThan(15);
});
