import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { readBlocks } from "rmscene-ts";
import { renderPage, renderPageLines } from "../index.ts";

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

test.each([
  ["a dashed flowchart", "flowchart LR\n A[Plan] -.->|Check| B[File]"],
  ["a bar and line chart", "xychart-beta\n bar [3,5]\n line [2,4]"],
  ["a weighted ribbon diagram", "sankey-beta\nA,B,2\nA,C,1"],
])("writes %s using the surrounding note's native pen weight", (_, diagram) => {
  const text = "Check the file before archiving the notes.";
  const note = ink(text);
  const diagramLines = ink([text, "```mermaid", diagram, "```"].join("\n")).slice(note.length);
  expect(diagramLines.length).toBeGreaterThan(0);
  const noteWidths = new Set(note.flatMap(({ points }) => points.map((p) => p.width)));
  const widths = new Set(diagramLines.flatMap(({ points }) => points.map((p) => p.width)));
  expect([...widths].filter((width) => !noteWidths.has(width))).toEqual([]);
  expect(new Set(diagramLines.map(({ tool }) => tool.name))).toEqual(new Set(note.map(({ tool }) => tool.name)));
  const noteScales = note.map(({ thicknessScale }) => thicknessScale);
  const diagramScales = diagramLines.map(({ thicknessScale }) => thicknessScale);
  // Both sets of strokes have natural per-stroke variation. Allow for unsampled extremes.
  expect(Math.min(...diagramScales)).toBeGreaterThanOrEqual(Math.min(...noteScales) * 0.99);
  expect(Math.max(...diagramScales)).toBeLessThanOrEqual(Math.max(...noteScales) * 1.01);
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

test("places an external diagram between notes and Mermaid ink in reading order", () => {
  const diagram = JSON.stringify({
    width: 200,
    height: 100,
    nodes: [{ id: "a", name: "Read", x: 20, y: 20, width: 120, height: 60 }],
  });
  const embed = "![Dashboard](<diagrams/my  map.diagram.json>)";
  const options = {
    loadDiagram(path: string) {
      expect(path).toBe("diagrams/my  map.diagram.json");
      return diagram;
    },
  };
  const standalone = renderPageLines(diagram, { format: "diagram" });
  expect(standalone.length).toBeGreaterThan(1);
  expect(renderPageLines(embed, options)).toEqual(standalone);
  const title = "# Intake";
  const tail = "~~~mermaid\nflowchart LR\n A --> B\n~~~\nDone";
  const lines = renderPageLines([title, embed, tail].join("\n"), options);
  const headingLength = renderPageLines(title).length;
  const placed = lines.slice(headingLength, headingLength + standalone.length).flatMap((line) => line.points);
  expect(Math.min(...placed.map((p) => p.y))).toBeGreaterThan(
    Math.max(...lines.slice(0, headingLength).flatMap((l) => l.points.map((p) => p.y))),
  );
  const diagramBottom = Math.max(...placed.map((point) => point.y));
  expect(
    lines.slice(headingLength + standalone.length).every((line) => line.points.every((p) => p.y > diagramBottom)),
  ).toBe(true);
});

test("reports include errors at their Markdown source line", () => {
  expect(() => renderPage("Intro\n![Demo](a.diagram.json)")).toThrow(/Line 2.*loadDiagram/);
  expect(() => renderPage("Intro\n![Demo](a.diagram.json)", { loadDiagram: () => "broken" })).toThrow(
    /Line 2.*a\.diagram\.json/,
  );
  const tallDiagram = JSON.stringify({ width: 200, height: 1050, nodes: [{ name: "Read", x: 20, y: 20 }] });
  expect(() => renderPage(tallDiagram, { format: "diagram" })).toThrow("diagram exceeds the page height");
  expect(() => renderPage("Intro\n![Demo](a.diagram.json)", { loadDiagram: () => tallDiagram })).toThrow(
    "Line 2: a.diagram.json: diagram exceeds the page height",
  );
  for (const target of [
    "https://example.invalid/a.diagram.json",
    "/local/a.diagram.json",
    "file:///local.diagram.json",
  ]) {
    let calls = 0;
    expect(() => renderPage(`Intro\n![Demo](${target})`, { loadDiagram: () => String(++calls) })).toThrow(
      /Line 2.*relative/,
    );
    expect(calls).toBe(0);
  }
});
