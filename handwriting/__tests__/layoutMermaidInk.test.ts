import { expect, test } from "bun:test";
import { readBlocks } from "rmscene-ts";
import { layoutMermaidInk } from "../layoutMermaidInk.ts";
import { serializeLayeredRm } from "../serializeLayeredRm.ts";

function diagram(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${content}</svg>`;
}

test("retains the visible regions of transformed shapes and text as round-trippable native strokes", () => {
  const shape = '<g transform="translate(20,10)"><circle cx="20" cy="20" r="10" fill="blue"/></g>';
  const text = '<text x="100" y="40" font-size="20" font-family="sans-serif">Review</text>';
  const { lines, height } = layoutMermaidInk(diagram(shape + text), -60, 120, 200);
  const bytes = serializeLayeredRm([{ name: "Diagram", lines }]);
  const roundTrip = readBlocks(bytes).flatMap((block) =>
    block.kind === "sceneLineItem" && block.item.value ? [block.item.value] : [],
  );
  const points = roundTrip.flatMap((line) => line.points);
  expect(height).toBe(100);
  expect(points.every((p) => p.x >= -30 && p.x < 140 && p.y >= 140 && p.y < 170)).toBe(true);
  expect(roundTrip.some((line) => line.colorRgba?.[2] === 255 && line.colorRgba[0] === 0)).toBe(true);
  expect(points.some((p) => p.x > 40)).toBe(true);
  expect(points.some((p) => p.x < 0 && p.x > -20)).toBe(true);
});

test("rejects a diagram taller than the paper before allocating a bitmap", () => {
  expect(() =>
    layoutMermaidInk('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="999999"/>', 0, 0, 200),
  ).toThrow("diagram exceeds the page height");
});

test("does not draw white or transparent paper as strokes", () => {
  expect(() => layoutMermaidInk(diagram('<rect width="100" height="10" fill="white"/>'), 0, 0, 200)).toThrow(
    "diagram contains no visible ink",
  );
});
