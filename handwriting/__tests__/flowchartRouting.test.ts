import assert from "node:assert/strict";
import { DOMParser, type Document } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { pointsOnPath, type Point } from "points-on-path";
import { renderMermaidSvg } from "../renderMermaidSvg.ts";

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
  const [shaft, marker] = Array.from(paths, (path) => pointsOnPath(path.getAttribute("d")!, 0.2)[0]!);
  assert(shaft && marker);
  return { shaft, marker };
}

function nodeBox(document: Document, id: string) {
  const node = group(document, "node", id);
  const [x, y] = node
    .getAttribute("transform")!
    .match(/-?[\d.]+/g)!
    .map(Number);
  assert(x !== undefined && y !== undefined);
  const rect = node.getElementsByTagName("rect")[0]!;
  return { x, y, width: Number(rect.getAttribute("width")), height: Number(rect.getAttribute("height")) };
}

// Distance off the line through the two endpoints, in SVG coordinates.
function deviation([x, y]: Point, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.abs(dx * (y - a[1]) - dy * (x - a[0])) / Math.hypot(dx, dy);
}

test("both labeled decision branches lead directly to their targets with aligned arrowheads", () => {
  const document = render(DECISION);
  for (const [target, label] of Object.entries({ C: "Yes", D: "No" })) {
    const id = `L_B_${target}_0`;
    const { shaft, marker } = edge(document, id);
    const start = shaft[0]!;
    const end = shaft.at(-1)!;
    const [tip, left, right] = marker;
    assert(tip && left && right);
    const base: Point = [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    expect(Math.abs(end[0] - start[0])).toBeGreaterThan(length / 3);
    expect(end[1] - start[1]).toBeGreaterThan(length / 3);
    expect(Math.max(...shaft.map((point) => deviation(point, start, end)))).toBeLessThan(length * 0.06);
    expect(deviation(base, start, end)).toBeLessThan(1.5);
    expect(deviation(tip, start, end)).toBeLessThan(1.5);
    expect(Math.hypot(tip[0] - start[0], tip[1] - start[1])).toBeGreaterThan(length);
    const box = nodeBox(document, target);
    expect(Math.abs(tip[0] - box.x)).toBeLessThan(box.width / 2);
    expect(tip[1]).toBeCloseTo(box.y - box.height / 2, 0);
    const caption = group(document, "edgeLabel", id);
    expect(caption.textContent).toBe(label);
    const rect = caption.getElementsByTagName("rect")[0]!;
    const width = Number(rect.getAttribute("width"));
    const height = Number(rect.getAttribute("height"));
    const centre: Point = [Number(rect.getAttribute("x")) + width / 2, Number(rect.getAttribute("y")) + height / 2];
    const radius = (width * Math.abs(end[1] - start[1]) + height * Math.abs(end[0] - start[0])) / (2 * length);
    const clearance = deviation(centre, start, end) - radius;
    expect(clearance).toBeGreaterThan(2);
    expect(clearance).toBeLessThan(height);
  }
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
  const excursion = Math.max(...shaft.map((point) => deviation(point, shaft[0]!, shaft.at(-1)!)));
  expect(excursion).toBeGreaterThan(15);
});
