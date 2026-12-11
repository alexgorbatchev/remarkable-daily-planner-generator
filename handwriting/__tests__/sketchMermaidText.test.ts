import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { tableMeasurer } from "@mermaid-js/core/text";
import { DOMParser } from "@xmldom/xmldom";
import type { Line } from "rmscene-ts";
import { renderArchitecturalText } from "../renderArchitecturalText.ts";
import { sketchMermaidText } from "../sketchMermaidText.ts";
import { createHandStyle } from "../strokePhysics.ts";

function sketch(xml: string, anchor = "start", baseline = "alphabetic", fontSize = 20) {
  const element = new DOMParser().parseFromString(xml, "image/svg+xml").documentElement;
  assert(element);
  return sketchMermaidText(element, fontSize, anchor, baseline, 42);
}

function note(text: string, fontSize = 20) {
  return renderArchitecturalText(text, 0, 0, Infinity, createHandStyle({ capHeight: fontSize * 0.76 }), { seed: 42 })
    .lines;
}

function penTrace(lines: readonly Line[]) {
  const { left, right, top, bottom } = bounds(lines);
  return lines.map((line) =>
    line.points.map((p) => [
      Math.round((1000 * (p.x - left)) / (right - left)),
      Math.round((1000 * (p.y - top)) / (bottom - top)),
      p.width,
      p.pressure,
    ]),
  );
}

test("keeps the note's strokes, word spacing and pen weight in a mixed-case decision label", () => {
  const text = "Gate open?";
  const label = sketch(`<text x="48" y="75">${text}</text>`, "middle");
  const expected = penTrace(note(text));
  expect(label).toHaveLength(expected.length);
  expect(penTrace(label)).toEqual(expected);
});

test("gives the decimal point visible pen weight and clearance at the chart's 14 px tick size", () => {
  const tick = sketch('<text y="20">1.5</text>', "start", "alphabetic", 14);
  const dot = tick[2]!;
  const five = tick[3]!;
  expect(bounds([dot]).bottom - bounds([dot]).top).toBeLessThan(3);
  expect(bounds([dot]).right).toBeLessThan(bounds([five]).left - 0.3);
  expect(dot.points.map((p) => p.width)).toEqual(note("1.5", 14)[2]!.points.map((p) => p.width));
});

function bounds(lines: readonly Line[]) {
  const points = lines.flatMap((line) => line.points);
  return {
    left: Math.min(...points.map((point) => point.x)),
    right: Math.max(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
}

test("writes native letter strokes and anchors them by the same width Mermaid reserved", () => {
  const xml = '<text x="48" y="75">AAA</text>';
  const start = sketch(xml);
  const middle = sketch(xml, "middle");
  const end = sketch(xml, "end");
  const width = tableMeasurer.width("AAA", { family: "sans-serif", weight: 400, size: 20 }, 0);
  expect(start.length).toBe(9);
  expect(start.every((line) => line.tool.name === "BALLPOINT_2" && line.points.length > 2)).toBe(true);
  expect(bounds(start).left - bounds(middle).left).toBeCloseTo(width / 2);
  expect(bounds(middle).left - bounds(end).left).toBeCloseTo(width / 2);
  expect(bounds(start).right).toBeLessThanOrEqual(48 + width + 1);
});

test("aligns axis text above, across, or below its tick according to its baseline", () => {
  const xml = '<text x="0" y="50">6</text>';
  expect(bounds(sketch(xml)).bottom).toBeCloseTo(50, -1);
  const middle = bounds(sketch(xml, "end", "middle"));
  expect((middle.top + middle.bottom) / 2).toBeCloseTo(50, -1);
  expect(bounds(sketch(xml, "middle", "text-before-edge")).top).toBeCloseTo(50, -1);
});

test("merges inline spans into one centered label and repositions each wrapped line", () => {
  const inline = sketch(
    '<text><tspan x="40" y="25">A </tspan><tspan>B</tspan><tspan x="40" y="65">C</tspan></text>',
    "middle",
  );
  const first = bounds(inline.filter((line) => line.points.every((point) => point.y < 30)));
  const second = bounds(inline.filter((line) => line.points.every((point) => point.y > 40)));
  expect((first.left + first.right) / 2).toBeCloseTo(40, -1);
  expect((second.left + second.right) / 2).toBeCloseTo(40, -1);
  expect(second.bottom - first.bottom).toBeCloseTo(40, -1);
  expect(first.right - first.left).toBeGreaterThan(25);
});

test("preserves superscript offsets, styled advances and blank spans", () => {
  const raised = sketch(
    '<text x="0" y="40"><tspan>A</tspan><tspan dy="-9" font-size="12">3</tspan><tspan dy="9">B</tspan><tspan> </tspan></text>',
  );
  const base = bounds(raised.slice(0, 3));
  const superscript = bounds(raised.slice(3, 4));
  const suffix = bounds(raised.slice(4));
  expect(superscript.left).toBeGreaterThan(base.right);
  expect(base.bottom - superscript.bottom).toBeCloseTo(9, -1);
  expect(suffix.bottom).toBeCloseTo(base.bottom, -1);
  expect(sketch("<text> </text>")).toHaveLength(0);
  expect(sketch("<text>&#x200b;</text>")).toHaveLength(0);
});

test("uses handwriting beside a symbol outside the note alphabet", () => {
  const prefix = sketch('<text x="12" y="40">Count</text>');
  const lines = sketch('<text x="12" y="40">Count ≈</text>');
  expect(lines.slice(0, prefix.length)).toEqual(prefix);
  const symbol = lines.slice(prefix.length);
  expect(symbol.length).toBeGreaterThan(0);
  const box = bounds(symbol);
  expect(box.left).toBeGreaterThan(bounds(prefix).right);
  expect(box.right - box.left).toBeGreaterThan(4);
  expect(box.bottom - box.top).toBeGreaterThan(2);
  expect(lines.every((line) => line.tool.name === "BALLPOINT_2")).toBe(true);
});

test("underlines a static class member and strikes a deleted label across its full span", () => {
  const text = '<text><tspan x="12" y="40">+publish()</tspan></text>';
  const normal = sketch(text);
  const decorated = sketch(text.replace('y="40"', 'y="40" text-decoration="underline line-through"'));
  const [underline, strike] = decorated.slice(normal.length);
  assert(underline && strike);
  expect(decorated.length).toBe(normal.length + 2);
  expect(bounds([underline]).left).toBeCloseTo(12);
  expect(bounds([underline]).right).toBeGreaterThanOrEqual(bounds(normal).right);
  expect(bounds([underline]).top).toBeGreaterThan(40);
  expect(bounds([strike]).bottom).toBeLessThan(40);
});
