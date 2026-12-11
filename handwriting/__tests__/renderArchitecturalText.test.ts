import assert from "node:assert";
import { describe, expect, test } from "bun:test";
import { measureTextWidth, renderArchitecturalText } from "../renderArchitecturalText.ts";
import { SeededRng } from "../SeededRng.ts";
import { createHandStyle } from "../strokePhysics.ts";

describe("renderArchitecturalText", () => {
  test("produces deterministic strokes for the same seed and distinct repeated letters", () => {
    const style = createHandStyle({ capHeight: 28, smallCapRatio: 0.6 });
    const first = renderArchitecturalText("EE", 0, 100, 600, style, { seed: 77, isAllCaps: true });
    const second = renderArchitecturalText("EE", 0, 100, 600, style, { seed: 77, isAllCaps: true });

    expect(first.endY).toBe(second.endY);
    expect(first.lines.length).toBe(8);
    expect(first.lines).toEqual(second.lines);

    const firstVertical = first.lines[0];
    const secondVertical = first.lines[4];
    assert(firstVertical !== undefined);
    assert(secondVertical !== undefined);
    expect(firstVertical.thicknessScale).not.toBe(secondVertical.thicknessScale);
  });

  test("renders smaller lowercase widths in small-caps mode than all-caps mode", () => {
    const style = createHandStyle({ capHeight: 30, smallCapRatio: 0.58 });
    const smallCapsWidth = measureTextWidth("GitHub App", style, false);
    const allCapsWidth = measureTextWidth("GitHub App", style, true);
    const kernedWidth = measureTextWidth("AV", style, true);
    const unkernedPairWidth =
      measureTextWidth("A", style, true) + style.tracking * style.capHeight + measureTextWidth("V", style, true);

    expect(smallCapsWidth).toBeLessThan(allCapsWidth);
    expect(kernedWidth).toBeLessThan(unkernedPairWidth);
  });

  test("wraps bullets, preserves blank paragraphs, and skips unknown glyphs safely", () => {
    const style = createHandStyle({ capHeight: 24, smallCapRatio: 0.6 });
    const singleLine = renderArchitecturalText("Short line", -400, 200, 900, style, { seed: 12 });
    const wrapped = renderArchitecturalText(
      "- First bullet that definitely wraps onto a second line\n\n  Indented ~ unknown",
      -400,
      200,
      260,
      style,
      { seed: 12 },
    );

    expect(wrapped.endY).toBeGreaterThan(singleLine.endY);
    expect(wrapped.lines.length).toBeGreaterThan(singleLine.lines.length);
  });

  test("SeededRng throws on empty choice", () => {
    const rng = new SeededRng(1);
    expect(() => rng.choice([])).toThrow(RangeError);
  });
});
