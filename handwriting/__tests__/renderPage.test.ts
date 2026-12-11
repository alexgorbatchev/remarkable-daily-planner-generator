import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { readBlocks } from "rmscene-ts";
import { renderPage } from "../index.ts";

function ink(source: string) {
  return readBlocks(renderPage(source)).flatMap((block) =>
    block.kind === "sceneLineItem" && block.item.value ? [block.item.value] : [],
  );
}

test("writes headings, sections, body text, bullets and native task marks in reading order", () => {
  const source = "# Agenda\n## Morning\nPlan\n\n- Coffee\n- [ ] Read\n- [x] File";
  const lines = ink(source);
  expect(ink(source.replaceAll("\n", "\r\n"))).toEqual(lines);
  expect(lines.length).toBeGreaterThan(ink("Agenda Morning Plan Coffee Read File").length);
  expect(ink("- [x] File").length - ink("- [ ] File").length).toBe(2);
  expect(ink("* Coffee")).toEqual(ink("- Coffee"));
  const first = lines.at(0);
  const last = lines.at(-1);
  assert(first && last);
  expect(new Set(lines.map((line) => line.color.name))).toEqual(new Set(["BLACK"]));
  expect(Math.min(...last.points.map((p) => p.y))).toBeGreaterThan(Math.max(...first.points.map((p) => p.y)));
});

test("wraps long paragraphs and places the following entry below every wrapped line", () => {
  const paragraph = "Review design ".repeat(18).trim();
  const wrapped = ink(paragraph);
  const next = ink(paragraph + "\nNext").slice(wrapped.length);
  const ys = wrapped.flatMap((line) => line.points.map((p) => p.y));
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(50);
  expect(Math.min(...next.flatMap((line) => line.points.map((p) => p.y)))).toBeGreaterThan(Math.max(...ys));
});

test("reports the source line when ink would be lost", () => {
  expect(() => renderPage("ok\nCall ☎")).toThrow("Line 2: unsupported handwriting character ☎");
  expect(() => renderPage("W".repeat(120))).toThrow("Line 1: text exceeds the page width");
  expect(() => renderPage("Item\n".repeat(100))).toThrow(/exceeds the page height/);
  expect(() => renderPage(" \n ")).toThrow("Page is empty");
});

test("flows fenced Mermaid diagrams between handwritten entries", () => {
  const source = ["# Plan", "```mermaid", "flowchart LR", "  A[Plan] --> B[Build]", "```"];
  const titleLength = ink("# Plan").length;
  const diagram = ink(source.join("\n")).slice(titleLength);
  expect(diagram.length).toBeGreaterThan(1);
  const points = diagram.flatMap((line) => line.points);
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));
  const result = ink([...source, "Done"].join("\r\n"));
  const title = result.slice(0, titleLength);
  const following = result.slice(titleLength + diagram.length);
  expect(Math.max(...title.flatMap((line) => line.points.map((point) => point.y)))).toBeLessThan(minY);
  expect(Math.min(...following.flatMap((line) => line.points.map((point) => point.y)))).toBeGreaterThan(maxY);
  expect(points.every((point) => point.x >= -616 && point.x <= 616)).toBe(true);
});

test("reports the opening source line for malformed or oversized Mermaid blocks", () => {
  expect(() => renderPage("Intro\n```mermaid\nflowchart TD")).toThrow("Line 2: unclosed Mermaid fence");
  expect(() => renderPage("Intro\n~~~mermaid\n  \n~~~")).toThrow("Line 2: empty Mermaid diagram");
  expect(() => renderPage("Intro\n```mermaid\nno such diagram\n```")).toThrow(/Line 2: Mermaid/);
  const crowded = "Item\n".repeat(39) + "```mermaid\nflowchart TD\n A --> B --> C --> D\n```";
  expect(() => renderPage(crowded)).toThrow("Line 40: diagram exceeds the page height");
});

test("lays out more than one Mermaid block on a page", () => {
  const first = "~~~mermaid\nflowchart LR\n A --> B\n~~~";
  const second = "````mermaid\nsequenceDiagram\n A->>B: Check\n````";
  const firstLines = ink(first);
  const secondLines = ink(second);
  const combined = ink(first + "\n" + second);
  expect(combined.length).toBe(firstLines.length + secondLines.length);
  const bottom = Math.max(...firstLines.flatMap((line) => line.points.map((point) => point.y)));
  expect(combined.slice(firstLines.length).every((line) => line.points.every((point) => point.y > bottom))).toBe(true);
});
