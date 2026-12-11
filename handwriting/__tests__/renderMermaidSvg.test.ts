import { DOMParser } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { renderMermaidSvg } from "../renderMermaidSvg.ts";

test("renders a local sequence diagram with SVG text and concrete paint", () => {
  const svg = renderMermaidSvg("sequenceDiagram\n    Agent->>Planner: Daily notes");
  expect(svg.includes(">Daily notes</")).toBe(true);
  expect(svg.includes('aria-roledescription="sequence"')).toBe(true);
  expect(svg.includes("var(--")).toBe(false);
});

test("preserves Mermaid's source location for malformed diagrams", () => {
  expect(() => renderMermaidSvg("flowchart LR\n A[")).toThrow(/line 2, column 3/i);
});

test("fits flowchart boxes to short handwritten labels", () => {
  const svg = renderMermaidSvg("flowchart LR\n A[Go] --> B[Log notes]");
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const [short, long] = Array.from(document.getElementsByTagName("rect"), (rect) => Number(rect.getAttribute("width")));
  expect(long!).toBeGreaterThan(short! + 12);
});

test("preserves an author's plot colors for a combined bar and line chart", () => {
  const svg = renderMermaidSvg(
    '---\nconfig:\n  themeVariables:\n    xyChart:\n      plotColorPalette: "#748aa1, #202020"\n---\n' +
      "xychart-beta\n x-axis [A, B]\n bar [3, 5]\n line [2, 4]",
  );
  expect(svg.includes('aria-roledescription="xychart"')).toBe(true);
  expect(svg.includes('fill="#748aa1"')).toBe(true);
  expect(svg.includes('stroke="#202020"')).toBe(true);
});

test("rejects image nodes before passing the SVG to a file-capable rasterizer", () => {
  const source = 'flowchart TD\n A@{ img: "https://example.invalid/map.png", label: "Map" }';
  expect(() => renderMermaidSvg(source)).toThrow("Mermaid image nodes cannot be rendered as offline ink");
});
