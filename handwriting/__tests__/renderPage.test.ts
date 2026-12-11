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
  expect(first.color.name).toBe("BLUE");
  expect(last.color.name).toBe("BLACK");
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
