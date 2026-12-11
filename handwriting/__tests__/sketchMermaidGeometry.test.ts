import assert from "node:assert";
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, test } from "bun:test";
import type { Point } from "rmscene-ts";
import { SeededRng } from "../SeededRng.ts";
import { sketchMermaidGeometry, type IMermaidGeometryPaint } from "../sketchMermaidGeometry.ts";
import { createHandStyle } from "../strokePhysics.ts";
import type { Point2D } from "../types.ts";

function orient(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function draw(
  markup: string,
  paint: Partial<IMermaidGeometryPaint> = {},
  project = (point: Point2D) => point,
  seed = 7,
) {
  const element = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
  assert(element);
  return sketchMermaidGeometry(
    element,
    project,
    { style: createHandStyle({ color: "BLUE" }), ...paint },
    new SeededRng(seed),
  );
}

describe("Mermaid geometry", () => {
  test("measured chart axes, ticks, and bar borders stay at their values for every pen seed", () => {
    for (const seed of [1, 7, 33, 57, 692, 2097]) {
      for (const length of [7, 1200]) {
        const { points } = draw(`<path d="M0 50h${length}"/>`, { measured: true }, undefined, seed)[0]!;
        expect(points[0]!.x).toBe(0);
        expect(points.at(-1)!.x).toBe(length);
        expect(points[0]!.y).toBe(50);
        expect(points.at(-1)!.y).toBeCloseTo(50, 8);
        expect(points.every(({ y }) => Math.abs(y - 50) <= (length === 7 ? 0.5 : 2.5))).toBe(true);
      }
      const perimeter = draw('<rect width="100" height="720"/>', { hatch: true, measured: true }, undefined, seed).at(
        -1,
      )!.points;
      for (const [cx, cy] of [
        [0, 0],
        [100, 0],
        [100, 720],
        [0, 720],
      ] as const) {
        expect(perimeter.some(({ x, y }) => Math.hypot(x - cx, y - cy) < 0.001)).toBe(true);
      }
      expect(
        perimeter.every(({ x, y }) => Math.min(Math.abs(x), Math.abs(x - 100), Math.abs(y), Math.abs(y - 720)) <= 2.5),
      ).toBe(true);
    }
  });
  test("a filled bar has one closed pen perimeter and every hatch ends on that actual perimeter", () => {
    const strokes = draw('<rect x="18" y="30" width="210" height="600"/>', { hatch: true });
    const perimeter = strokes.at(-1)!.points;
    expect(perimeter[0]!.x).toBeCloseTo(perimeter.at(-1)!.x, 7);
    expect(perimeter[0]!.y).toBeCloseTo(perimeter.at(-1)!.y, 7);
    for (const stroke of strokes.slice(0, -1)) {
      for (const end of [stroke.points[0]!, stroke.points.at(-1)!]) {
        const distances = perimeter.slice(1).map((b, i) => {
          const a = perimeter[i]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((end.x - a.x) * dx + (end.y - a.y) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(end.x - a.x - t * dx, end.y - a.y - t * dy);
        });
        expect(Math.min(...distances)).toBeLessThan(0.25);
      }
    }
  });

  test("hatches a translated bar through the far corner and clips every stroke to its sides", () => {
    const lines = draw('<rect x="10" y="20" width="60" height="150"/>', { hatch: true, outline: false }, ([x, y]) => [
      x - 50,
      y + 10,
    ]);
    const points = lines.flatMap((line) => line.points);
    expect(lines.length).toBeGreaterThan(8);
    expect(points.every(({ x, y }) => x >= -42 && x <= 22 && y >= 28 && y <= 182)).toBe(true);
    expect(points.some(({ x, y }) => x >= 12 && y >= 166)).toBe(true);
    expect(lines.every((line) => line.points.length > 2 && line.color.name === "BLUE")).toBe(true);
  });

  test("long hatch marks vary their angle and spacing across the face of a bar", () => {
    const hatch = draw('<rect width="120" height="380"/>', { hatch: true, outline: false });
    const crossing = hatch
      .map(({ points }) => [points[0]!, points.at(-1)!] as const)
      .filter(([a, b]) => Math.abs(a.x - b.x) > 119);
    expect(crossing.length).toBeGreaterThan(8);
    const slopes = crossing.map(([a, b]) => (b.y - a.y) / (b.x - a.x));
    expect(Math.max(...slopes) - Math.min(...slopes)).toBeGreaterThan(0.07);
    const heights = crossing.map(([a, b]) => (a.y + b.y) / 2);
    const gaps = heights.slice(1).map((height, i) => Math.abs(height - heights[i]!));
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(3);
  });

  test("hatches both sides of a compound path without crossing its hole", () => {
    const lines = draw('<path d="M0 0H120V100H0Z M30 25H90V75H30Z"/>', { hatch: true, outline: false });
    const points = lines.flatMap((line) => line.points);
    expect(points.some(({ x, y }) => x > 96 && y > 30 && y < 70)).toBe(true);
    expect(points.some(({ x, y }) => x < 24 && y > 30 && y < 70)).toBe(true);
    expect(points.some(({ x, y }) => x > 33 && x < 87 && y > 28 && y < 72)).toBe(false);
  });

  test("keeps a tiny filled relation marker visibly distinct from its hollow counterpart", () => {
    const diamond = '<path class="marker composition" d="M0 6 9 1 18 6 9 11Z"/>';
    const hatch = draw(diamond, { hatch: true, hatchGap: 1.3 }).slice(0, -1);
    expect(hatch.length).toBeGreaterThanOrEqual(7);
    const middle = hatch.flatMap((stroke) => stroke.points).filter(({ x, y }) => x > 6 && x < 12 && y > 4 && y < 8);
    expect(middle.length).toBeGreaterThanOrEqual(3);
    expect(
      draw(diamond)
        .flatMap((stroke) => stroke.points)
        .some(({ x, y }) => x > 8 && x < 10 && y > 5 && y < 7),
    ).toBe(false);
  });

  test("gives straight sides separate pen strokes and leaves disconnected subpaths disconnected", () => {
    const box = draw('<rect x="5" width="180" height="65"/>');
    expect(box).toHaveLength(4);
    expect(draw('<polygon points="0,-25 25,0 0,25 -25,0"/>').length).toBe(4);
    expect(draw('<polyline points="0,10 20,0 40,30"/>').length).toBe(2);
    const farPaths = draw('<path d="M0 0h20 m100 100v20"/>');
    expect(farPaths.length).toBe(2);
    expect(farPaths.flatMap((line) => line.points).some(({ x }) => x > 30 && x < 100)).toBe(false);
  });

  test("preserves curved outlines, rounded rectangles, mixed paths and dash gaps", () => {
    for (const shape of [
      '<circle cx="60" cy="50" r="40"/>',
      '<ellipse cx="60" cy="50" rx="40" ry="36"/>',
      '<rect x="20" y="14" width="80" height="72" rx="32"/>',
    ]) {
      const points = draw(shape).flatMap((line) => line.points);
      expect(points.length).toBeGreaterThan(24);
      expect(points.some(({ x, y }) => x < 24 && y > 39 && y < 61)).toBe(true);
      expect(points.some(({ x, y }) => x > 92 && y > 39 && y < 61)).toBe(true);
      expect(points.some(({ x, y }) => x < 24 && y < 23)).toBe(false);
    }
    const curve = draw('<path d="M0 0Q30 80 60 0T120 0S170 30 200 0 M220 20A30 10 0 0 0 280 20"/>');
    expect(curve.length).toBe(2);
    const dashed = draw('<line x1="0" y1="10" x2="200" y2="10"/>', { dashed: true });
    assert(dashed[0] && dashed[1]);
    expect(dashed.length).toBeGreaterThan(4);
    expect(dashed[1].points[0]!.x - dashed[0].points.at(-1)!.x).toBeGreaterThan(4);
  });

  test("boxes have no corner marks and can add a closed inner outline in the same pen", () => {
    const box = '<rect x="20" y="18" width="180" height="90"/>';
    for (const dashed of [false, true]) {
      const outer = draw(box, { dashed });
      if (!dashed) expect(outer).toHaveLength(4);
      const doubled = draw(box, { dashed, doubleOutline: true });
      expect(doubled.slice(0, -1)).toEqual(outer);
      const inner = doubled.at(-1)!;
      const first = inner.points[0]!;
      const last = inner.points.at(-1)!;
      expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(0.01);
      expect(inner.points.every(({ x, y }) => x > 20 && x < 200 && y > 18 && y < 108)).toBe(true);
      expect(inner.thicknessScale).toBe(outer[0]!.thicknessScale);
      expect(inner.color).toEqual(outer[0]!.color);
    }
  });

  test("keeps the two outlines apart when long hand-drawn edges bow inwards", () => {
    const [top, right, bottom, left, inner] = draw(
      '<rect x="20" y="18" width="800" height="90"/>',
      { doubleOutline: true },
      undefined,
      1,
    );
    for (const edge of [top!, right!, bottom!, left!]) {
      for (const [i, b] of edge.points.slice(1).entries()) {
        const a = edge.points[i]!;
        const crosses = inner!.points.slice(1).some((d, j) => {
          const c = inner!.points[j]!;
          return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
        });
        expect(crosses).toBe(false);
      }
    }
  });

  test("opens triangular flow and message arrowheads while preserving other marker shapes", () => {
    for (const [markup, strokes] of [
      ['<path class="marker" d="M28 10L20 14L20 6Z"/>', 3],
      ['<polygon class="arrowhead" stroke-width="1" points="10,4 20,9 10,14"/>', 2],
      ['<polygon class="arrowhead" points="0,0 10,8 0,8"/>', 3],
    ] as const) {
      const head = draw(markup);
      expect(head.length).toBe(strokes);
      expect(head.every((line) => line.points.length > 2)).toBe(true);
    }
    expect(draw('<path class="marker aggregation" d="M0 10L10 5L20 10L10 15Z"/>').length).toBe(4);
  });

  test("marks each measured data value, including a collinear point and a single observation", () => {
    const series = draw('<path d="M0 0L30 30L60 60"/>', { pointMarks: true });
    expect(series.length).toBe(8);
    const singleton = draw('<path d="M40 40Z"/>', { pointMarks: true });
    expect(singleton.length).toBe(2);
    expect(
      singleton.flatMap((mark) => mark.points).every(({ x, y }) => Math.abs(x - 40) < 10 && Math.abs(y - 40) < 10),
    ).toBe(true);
  });

  test("ignores degenerate geometry", () => {
    for (const shape of [
      '<circle r="0"/>',
      '<rect width="0" height="150"/>',
      '<path d=""/>',
      "<polygon/>",
      "<line/>",
      "<g/>",
    ]) {
      expect(draw(shape, { hatch: true })).toEqual([]);
    }
  });
});
