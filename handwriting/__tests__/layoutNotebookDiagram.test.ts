import { expect, test } from "bun:test";
import { tableMeasurer } from "@mermaid-js/core/text";
import type { Line } from "rmscene-ts";
import type { NotebookDiagramSource } from "../index.ts";
import { layoutNotebookDiagram } from "../layoutNotebookDiagram.ts";

function draw(source: unknown, width = 400) {
  return layoutNotebookDiagram(JSON.stringify(source), 0, 0, width);
}

function inkInBand(lines: readonly Line[], top: number, bottom: number) {
  return lines.filter((line) => line.points.every((point) => point.y >= top && point.y <= bottom));
}

test("renders a composed canvas as deterministic black native handwriting at the requested position", () => {
  const scene: NotebookDiagramSource = {
    width: 400,
    height: 280,
    headings: [{ x: 20, y: 10, text: "Field notes", detail: "Morning route" }],
    zones: [{ x: 10, y: 75, width: 380, height: 180, label: "Crew", detail: "Hand-off" }],
    nodes: [
      { id: "A", name: "Read", x: 25, y: 120, width: 120, height: 90, tag: "INPUT", lines: ["Maps & logs"] },
      { id: "B", name: "Clear?", kind: "decision", x: 230, y: 120, width: 120, height: 90, dashed: true },
    ],
    arrows: [{ from: "A", to: "B", label: "Review" }],
  };
  const ink = draw(scene);
  expect(ink.height).toBe(280);
  expect(layoutNotebookDiagram(scene, 0, 0, 400)).toEqual(ink);
  const moved = layoutNotebookDiagram(JSON.stringify(scene), -450, 200, 400);
  expect(moved.lines[0]!.points[0]!.x).toBeCloseTo(ink.lines[0]!.points[0]!.x - 450);
  expect(moved.lines[0]!.points[0]!.y).toBeCloseTo(ink.lines[0]!.points[0]!.y + 200);
  expect(moved.lines.every((line) => line.tool.name === "BALLPOINT_2" && line.color.name === "BLACK")).toBe(true);
  expect(inkInBand(ink.lines, 8, 60).length).toBeGreaterThan(10);
  expect(draw(scene, 200).height).toBe(140);
});

test("leaves a real gap behind the group name across its top edge", () => {
  const zone = { x: 10, y: 50, width: 280, height: 100, label: "My group" };
  const { lines } = draw({ width: 320, height: 180, zones: [zone] }, 320);
  const gap = tableMeasurer.width(zone.label, { size: 14, weight: 400, family: "sans-serif" }, 0);
  const y = zone.y;
  const points = lines.filter((line) => line.points.some((point) => point.x > 160)).flatMap((line) => line.points);
  expect(points.some((p) => Math.abs(p.y - y) < 3 && p.x > 140)).toBe(true);
  expect(points.some((p) => Math.abs(p.y - y) < 3 && p.x > zone.x + 18 && p.x < zone.x + 18 + gap)).toBe(false);
});

test("wraps a long card name between words and keeps both rows inside the card", () => {
  const node = { id: "a", name: "Summit weather", x: 20, y: 20, width: 90, height: 70 };
  const { lines } = draw({ width: 140, height: 110, nodes: [node] }, 140);
  const letters = lines.filter((line) => line.points.every((p) => p.x > 28 && p.x < 102));
  expect(inkInBand(letters, 25, 54).length).toBeGreaterThan(4);
  expect(inkInBand(letters, 55, 83).length).toBeGreaterThan(4);
});

test("adds an inner outline only to a positioned node that opts in", () => {
  for (const kind of ["card", "decision"]) {
    const node = { name: "A", kind, x: 20, y: 60, width: 130, height: 90 };
    const plain = draw({ nodes: [node] }).lines;
    expect(draw({ nodes: [{ ...node, doubleOutline: false }] }).lines).toEqual(plain);
    expect(draw({ nodes: [{ ...node, doubleOutline: true }] }).lines).toHaveLength(plain.length + 1);
  }
});

test.each([false, true])("joins an arrow to a dashed card with doubleOutline=%s", (doubleOutline) => {
  const { lines } = draw(
    {
      width: 380,
      height: 200,
      nodes: [
        { name: "A", x: 20, y: 60, width: 80, height: 80 },
        { name: "B", x: 200, y: 50, width: 80, height: 100, dashed: true, doubleOutline },
      ],
      arrows: [{ from: "A", to: "B" }],
    },
    380,
  );
  const nearHead = lines.filter(
    ({ points }) => points[0]!.x > 180 && points[0]!.x < 196 && Math.abs(points[0]!.y - 100) < 12,
  );
  expect(nearHead.length).toBeGreaterThanOrEqual(2);
  for (const { points } of nearHead) {
    expect(Math.hypot(points.at(-1)!.x - 200, points.at(-1)!.y - 100)).toBeLessThan(8);
  }
});

test("draws the coffee lot return arrow as one bowed stroke with sweeping turns", async () => {
  const scene = await Bun.file(new URL("../../examples/coffee-lot.diagram.json", import.meta.url)).text();
  const { lines } = layoutNotebookDiagram(scene, 0, 0, 756);
  const shafts = lines.filter(({ points }) => points[0]!.x > 590 && points.at(-1)!.x < 230);
  expect(shafts).toHaveLength(1);
  const { points } = shafts[0]!;
  const [start, middle, end] = [510, 415, 320].map((x) =>
    points.reduce((a, b) => (Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b)),
  );
  const proportion = (middle!.x - start!.x) / (end!.x - start!.x);
  const straightY = start!.y + proportion * (end!.y - start!.y);
  expect(middle!.y - straightY).toBeGreaterThan(3);
  expect(middle!.y - straightY).toBeLessThan(9);
  const drop = points.filter(({ x, y }) => x < 320 && y >= 260 && y <= 308);
  const verticalRun = drop.filter(({ x }) => Math.abs(x - 284) < 1.5);
  expect((verticalRun.at(-1)?.y ?? 0) - (verticalRun[0]?.y ?? 0)).toBeLessThan(32);
});

test("reports the node or group that cannot hold its supplied label", () => {
  const node = { id: "A", name: "Supercalifragilistic", x: 10, y: 10, width: 42, height: 60 };
  expect(() => draw({ nodes: [node] })).toThrow('node "A" needs more width for "Supercalifragilistic"');
  expect(() => draw({ nodes: [{ ...node, name: "A", height: 20, lines: ["B"] }] })).toThrow(
    'node "A" needs more height for its text',
  );
  expect(() =>
    draw({ nodes: [{ ...node, kind: "decision", name: "ALPHA", width: 130, height: 52, lines: ["B"] }] }),
  ).toThrow('decision "A" needs more width or height for "ALPHA"');
  expect(() => draw({ zones: [{ x: 10, y: 20, width: 40, height: 60, label: "This zone" }] })).toThrow(
    'zone "This zone" needs more width for its text',
  );
  expect(() =>
    draw({ zones: [{ x: 10, y: 20, width: 90, height: 60, label: "A", detail: "This description goes on" }] }),
  ).toThrow('zone "A" needs more width for its text');
  expect(() => draw({ zones: [{ x: 10, y: 20, width: 100, height: 20, label: "A", detail: "B" }] })).toThrow(
    'zone "A" needs more height for its detail',
  );
});
