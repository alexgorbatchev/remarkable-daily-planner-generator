import assert from "node:assert";
import { describe, expect, test } from "bun:test";
import { PAPER_PRO_HIGHLIGHT_RGBA } from "../constants.ts";
import { SeededRng } from "../SeededRng.ts";
import {
  makeHighlight,
  markCheckbox,
  sketchArchBox,
  sketchArrow,
  sketchCalloutCircle,
  sketchCurve,
  sketchCylinder,
  sketchDoubleUnderline,
  sketchLine,
} from "../sketchPrimitives.ts";
import { catmullRomSample, createHandStyle, pointsToRm } from "../strokePhysics.ts";

describe("sketchPrimitives and strokePhysics", () => {
  test("handles short and empty point lists in stroke physics", () => {
    const rng = new SeededRng(9);
    expect(catmullRomSample([])).toEqual([]);
    expect(catmullRomSample([[5, 10]])).toEqual([[5, 10]]);
    expect(pointsToRm([], rng, 1, 0.5, 0.5)).toEqual([]);

    const single = pointsToRm([[5, 10]], rng, 1, 0.5, 0.5);
    expect(single.length).toBe(1);
    assert(single[0] !== undefined);
    expect(single[0].x).toBe(5);
    expect(single[0].y).toBe(10);
  });

  test("draws sketchy lines, double passes, underlines, curves, and arrows", () => {
    const rng = new SeededRng(42);
    const style = createHandStyle({ color: "BLUE", tool: "BALLPOINT_2" });

    expect(sketchLine([10, 10], [10, 10], style, rng)).toEqual([]);
    expect(sketchLine([0, 0], [200, 0], style, rng, { overshootPx: 6 }).length).toBe(1);
    expect(sketchLine([0, 0], [200, 0], style, rng, { hasDoublePass: true }).length).toBe(2);
    expect(sketchDoubleUnderline([0, 100], [300, 100], style, rng).length).toBe(2);

    const curve = sketchCurve(
      [
        [0, 0],
        [60, 40],
        [140, 10],
      ],
      style,
      rng,
    );
    expect(curve.points.length).toBeGreaterThan(10);

    const straightArrow = sketchArrow(
      [
        [0, 0],
        [120, 0],
      ],
      style,
      rng,
    );
    const curvedArrow = sketchArrow(
      [
        [0, 0],
        [60, 40],
        [140, 80],
      ],
      style,
      rng,
    );
    const dashedArrow = sketchArrow(
      [
        [0, 0],
        [0, 90],
        [0, 180],
      ],
      style,
      rng,
      { isDashed: true },
    );

    expect(straightArrow.length).toBe(3);
    expect(curvedArrow.length).toBe(3);
    expect(dashedArrow.length).toBeGreaterThan(4);
  });

  test("draws architectural boxes, cylinders, callouts, highlights, and checkboxes", () => {
    const rng = new SeededRng(101);
    const style = createHandStyle({ capHeight: 26, color: "BLUE" });

    const plainBox = sketchArchBox(0, 0, 220, 100, "API", style, rng, { hasHatchShadow: false });
    const hatchedBox = sketchArchBox(0, 0, 240, 130, "QUEUE", style, rng, {
      sublabel: "30s lease",
      hasHatchShadow: true,
      hasDoublePass: true,
    });
    expect(hatchedBox.length).toBeGreaterThan(plainBox.length);

    const cylinder = sketchCylinder(300, 200, 120, 160, "DB", style, rng);
    expect(cylinder.length).toBeGreaterThan(6);

    const callout = sketchCalloutCircle(100, 100, 20, "1", style, rng);
    expect(callout.length).toBeGreaterThan(2);

    const greenHl = makeHighlight(-200, 100, 300, "green", rng);
    const yellowHl = makeHighlight(-200, 100, 340, "yellow", rng);
    expect(greenHl.colorRgba).toEqual(PAPER_PRO_HIGHLIGHT_RGBA.green);
    expect(yellowHl.colorRgba).toEqual(PAPER_PRO_HIGHLIGHT_RGBA.yellow);

    const outlineBox = markCheckbox("outline", -620, 250, style, rng);
    const xBox = markCheckbox("x", -620, 300, style, rng);
    const filledBox = markCheckbox("filled", -620, 350, style, rng);
    expect(outlineBox.length).toBe(4);
    expect(xBox.length).toBe(6);
    expect(filledBox.length).toBeGreaterThan(6);
  });
});
