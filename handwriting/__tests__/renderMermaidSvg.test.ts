import { DOMParser } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { renderMermaidSvg } from "../renderMermaidSvg.ts";

test("renders a local sequence diagram with SVG text and concrete paint", () => {
  const svg = renderMermaidSvg("sequenceDiagram\n    Agent->>Planner: Daily notes");
  expect(svg.includes(">Daily notes</")).toBe(true);
  expect(svg.includes('aria-roledescription="sequence"')).toBe(true);
  expect(svg.includes("var(--")).toBe(false);
});

test("puts both directions of sequence message just above their shafts and preserves specified spacing", () => {
  const source = "sequenceDiagram\n Crew->>Lab: Deliver samples\n Lab-->>Crew: Confirm<br/>receipt";
  const render = (frontmatter: string) => {
    const doc = new DOMParser().parseFromString(renderMermaidSvg(frontmatter + source), "image/svg+xml");
    const messages = Array.from(doc.getElementsByClassName("messageText"));
    const shafts = Array.from(doc.getElementsByTagName("line")).filter((line) =>
      line.getAttribute("class")!.startsWith("messageLine"),
    );
    const gaps = messages.map((message, i) => {
      const lastLine = Array.from(message.getElementsByTagName("tspan")).at(-1) ?? message;
      return Number(shafts[i]!.getAttribute("y1")) - Number(lastLine.getAttribute("y"));
    });
    return { gaps, shafts: shafts.map(String), boxes: Array.from(doc.getElementsByTagName("rect"), String) };
  };
  const sketch = render("");
  const explicit = render("---\nconfig:\n  sequence:\n    boxMargin: 10\n---\n");
  expect(sketch.shafts).toEqual(explicit.shafts);
  expect(sketch.boxes).toEqual(explicit.boxes);
  expect(sketch.gaps).toHaveLength(2);
  for (const [i, gap] of sketch.gaps.entries()) {
    expect(gap).toBeGreaterThanOrEqual(3);
    expect(gap).toBeLessThanOrEqual(6);
    expect(explicit.gaps[i]!).toBeGreaterThan(gap + 3);
  }
});

test("preserves the room around a sequence number and a self-loop", () => {
  const source = "sequenceDiagram\n autonumber\n A->>B: Deliver\n A->>A: Check";
  const messageY = (boxMargin: string) => {
    const frontmatter = `---\nconfig:\n  sequence:\n    messageAlign: left\n${boxMargin}---\n`;
    const doc = new DOMParser().parseFromString(renderMermaidSvg(frontmatter + source), "image/svg+xml");
    return Array.from(doc.getElementsByClassName("messageText"), (message) => Number(message.getAttribute("y")));
  };
  const sketch = messageY("");
  expect(sketch).toHaveLength(2);
  expect(sketch).toEqual(messageY("    boxMargin: 10\n"));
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

test.each([
  ["vertical", "0 --> 6", "y", "height", 1],
  ["horizontal", "0 --> 6", "x", "width", 0],
  ["vertical", "6 --> 0", "y", "height", 1],
  ["horizontal", "6 --> 0", "x", "width", 0],
] as const)("anchors %s bars at zero on a %s scale", (orientation, range, position, extent, component) => {
  const svg = renderMermaidSvg(
    `xychart-beta ${orientation}\n x-axis [A, B, C]\n y-axis ${range}\n bar [0,3,6]\n line [0,3,6]`,
  );
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const bars = Array.from(document.getElementsByClassName("bar-plot-0")[0]!.getElementsByTagName("rect"));
  const path = document.getElementsByClassName("line-plot-1")[0]!.getElementsByTagName("path")[0]!.getAttribute("d")!;
  const coordinates = path
    .slice(1)
    .split("L")
    .map((point) => Number(point.split(",")[component]));
  const zero = coordinates[0]!;
  expect(bars).toHaveLength(3);
  expect(coordinates).toHaveLength(bars.length);
  expect(Number(bars[0]!.getAttribute(extent))).toBe(0);
  for (const [i, bar] of bars.entries()) {
    const value = coordinates[i]!;
    expect(Number(bar.getAttribute(position))).toBeCloseTo(Math.min(zero, value), 1);
    expect(Number(bar.getAttribute(extent))).toBeCloseTo(Math.abs(value - zero), 1);
  }
});

test("rejects image nodes before passing the SVG to a file-capable rasterizer", () => {
  const source = 'flowchart TD\n A@{ img: "https://example.invalid/map.png", label: "Map" }';
  expect(() => renderMermaidSvg(source)).toThrow("Mermaid image nodes cannot be rendered as offline ink");
});
