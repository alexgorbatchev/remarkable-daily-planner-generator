import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { SeededRng } from "../SeededRng.ts";
import { sketchMermaidRibbon } from "../sketchMermaidRibbon.ts";
import { createHandStyle } from "../strokePhysics.ts";
import type { Point2D } from "../types.ts";

function ribbon(d: string, width: number, project = (point: Point2D) => point) {
  const path = new DOMParser().parseFromString(`<path d="${d}"/>`, "image/svg+xml").documentElement;
  assert(path);
  return sketchMermaidRibbon(path, project, width, createHandStyle({ color: "BLUE" }), new SeededRng(31));
}

function scaleToPage([x, y]: Point2D): Point2D {
  return [2 * x + 9, 1.5 * y + 5];
}

test("draws proportional band widths at both node slots in transformed page coordinates", () => {
  const path = "M10,30C80,30 80,70 150,70";
  for (const weight of [24, 48]) {
    const strokes = ribbon(path, weight, scaleToPage);
    expect(strokes.length).toBeGreaterThan(3);
    const perimeter = strokes.at(-1)!.points;
    for (const [x, y] of [
      [10, 30],
      [150, 70],
    ] as const) {
      for (const side of [-1, 1]) {
        const [sx, sy] = scaleToPage([x, y + (side * weight) / 2]);
        expect(perimeter.some((p) => Math.hypot(p.x - sx, p.y - sy) < 0.1)).toBe(true);
      }
    }
  }
});

test("distinguishes crossing flows by the direction of their hatching", () => {
  const up = ribbon("M0,80C80,80 80,0 160,0", 16);
  const down = ribbon("M0,0C80,0 80,80 160,80", 16);
  function hatchDirection(lines: typeof up) {
    const p = lines.find((line) => Math.abs(line.points[0]!.x - line.points.at(-1)!.x) > 5)!.points;
    return Math.sign((p.at(-1)!.x - p[0]!.x) * (p.at(-1)!.y - p[0]!.y));
  }
  expect(hatchDirection(up)).toBe(-hatchDirection(down));
});

test("keeps a narrow flow legible and skips paths without drawable length or weight", () => {
  expect(ribbon("M2,0C80,0 80,80 160,80", 0.8)).toHaveLength(1);
  expect(ribbon("M2,0C80,0 80,80 160,80", 0)).toEqual([]);
  expect(ribbon("M2,0", 8)).toEqual([]);
  expect(ribbon("", 8)).toEqual([]);
});
