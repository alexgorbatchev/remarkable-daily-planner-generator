import { DOMParser } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { readBlocks, readTree, renderSvg } from "rmscene-ts";
import { layoutMermaidInk } from "../layoutMermaidInk.ts";
import { renderMermaidSvg } from "../renderMermaidSvg.ts";
import { serializeLayeredRm } from "../serializeLayeredRm.ts";

function diagram(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">${content}</svg>`;
}

function draw(source: string) {
  return layoutMermaidInk(renderMermaidSvg(source), 0, 0, 700).lines;
}

function diagramPens(source: string) {
  return new Set(draw(source).map((line) => line.color.name));
}

test.each([
  ["flowchart", "flowchart LR\n A --> B"],
  ["sequence", "sequenceDiagram\n Agent->>Planner: Check"],
  ["mind map", "mindmap\n  root((Trip))\n    Food\n    Gear"],
  ["timeline", "timeline\n 2025 : Plan\n 2026 : Survey"],
  ["C4 system", 'C4Context\nSystem(a, "Library")'],
  ["built-in architecture icon", "architecture-beta\n service disk(disk)[Storage]"],
  ["journey with one actor", "journey\n section Trip\n Travel: 3: Crew"],
  ["bar and line", "xychart-beta\n bar [3,5]\n line [2,4]"],
  ["single pie slice", 'pie\n "Survey": 1'],
  ["single flow", "sankey-beta\nA,B,2\nB,C,2"],
])("uses only black ink for an ordinary %s", (_, source) => {
  expect(diagramPens(source)).toEqual(new Set(["BLACK"]));
});

test("gives only flowchart nodes marked double-outline a second outline", () => {
  const source = "flowchart LR\n A[One] --> B[Two]";
  const plain = draw(source);
  const marked = draw(`${source}\n class B double-outline`);
  expect(marked).toHaveLength(plain.length + 1);
  expect(draw(`${source}\n class A,B double-outline`)).toHaveLength(plain.length + 2);
  expect(draw(`${source}\n class B nearly-double-outline`)).toEqual(plain);
});

test("draws a plain flowchart box without corner strokes", () => {
  const svg = diagram('<g class="node"><rect x="30" y="20" width="100" height="40"/></g>').replace(
    'width="200"',
    'aria-roledescription="flowchart" width="200"',
  );
  expect(layoutMermaidInk(svg, 0, 0, 200).lines).toHaveLength(4);
});

test("keeps an authored status color and distinguishes overlapping line series", () => {
  expect(diagramPens("flowchart LR\n A --> B\n style B fill:#ff0000")).toEqual(new Set(["BLACK", "RED"]));
  expect(diagramPens("xychart-beta\n line [3,5]\n line [2,4]")).toEqual(new Set(["BLACK", "BLUE"]));
});

test("draws the glyph inside built-in architecture icons in ink", () => {
  const [disk, server] = ["disk", "server"].map(
    (name) =>
      layoutMermaidInk(renderMermaidSvg(`architecture-beta\n service a(${name})[Storage]`), 0, 0, 400).lines.length,
  );
  expect(disk).not.toBe(server);
});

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
  expect(points.every((p) => p.x >= -31 && p.x < 140 && p.y >= 139 && p.y < 171)).toBe(true);
  expect(roundTrip.some((line) => line.color.name === "BLUE")).toBe(true);
  expect(roundTrip.every((line) => line.tool.name === "BALLPOINT_2")).toBe(true);
  expect(roundTrip.some((line) => line.points.length > 4 && new Set(line.points.map((p) => p.pressure)).size > 2)).toBe(
    true,
  );
  expect(points.some((p) => p.x > 40)).toBe(true);
  expect(points.some((p) => p.x < 0 && p.x > -20)).toBe(true);
});

test("rejects a diagram taller than the paper before drawing", () => {
  expect(() =>
    layoutMermaidInk('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="999999"/>', 0, 0, 200),
  ).toThrow("diagram exceeds the page height");
});

test("leaves a gap in the connector under its label without adding white ink", () => {
  const content =
    '<path d="M0,50H200" fill="none" stroke="black"/>' +
    '<g class="edgeLabel"><rect x="72" y="35" width="56" height="30" fill="white" stroke="black"/></g>';
  const { lines } = layoutMermaidInk(diagram(content), 0, 0, 200);
  expect(lines.every((line) => line.color.name !== "WHITE")).toBe(true);
  expect(
    lines.every(
      (line) =>
        !line.points.some((p, i) => {
          const prev = line.points[i - 1];
          return (
            prev &&
            Math.min(prev.x, p.x) < 125 &&
            Math.max(prev.x, p.x) > 75 &&
            p.y > 40 &&
            p.y < 60 &&
            prev.y > 40 &&
            prev.y < 60
          );
        }),
    ),
  ).toBe(true);
});

test("does not draw white or transparent paper as strokes", () => {
  expect(() => layoutMermaidInk(diagram('<rect width="100" height="10" fill="white"/>'), 0, 0, 200)).toThrow(
    "diagram contains no visible ink",
  );
});

test("a label beside the shaft leaves continuous ink even where its SVG backing overlaps", () => {
  const svg =
    '<svg viewBox="0 0 200 100" aria-roledescription="flowchart">' +
    '<path d="M20 40H180" stroke="blue" fill="none"/><g class="edgeLabel">';
  const render = (backdrop: string, baseline: number) =>
    layoutMermaidInk(svg + backdrop + `<text x="80" y="${baseline}" font-size="16">Yes</text></g></svg>`, 0, 0, 200)
      .lines;
  const backdrop = '<rect x="72" y="15" width="48" height="36" rx="6" fill="white" stroke="black"/>';
  const beside = render(backdrop, 33);
  expect(beside).toEqual(render("", 33));
  expect(beside.filter((line) => line.color.name === "BLUE")).toHaveLength(1);
  const [before, after] = render(backdrop, 46).filter((line) => line.color.name === "BLUE");
  // An unavoidable inline label clears only the handwriting, leaving ink under the backing on either side.
  expect(before!.points.at(-1)!.x).toBeGreaterThan(72);
  expect(after!.points[0]!.x).toBeLessThan(120);
  expect(after!.points[0]!.x).toBeGreaterThan(before!.points.at(-1)!.x);
});

test.each([
  ["TD", 1],
  ["BT", 1],
  ["TD", 1.6],
  ["BT", 1.6],
] as const)(
  "parallel arrows sharing both nodes keep their labels close outside each continuous shaft in %s at %fx",
  (direction, scale) => {
    // Distinct authored inks identify each shaft and its lettering in the native page.
    const svg = renderMermaidSvg(`flowchart ${direction}
    A[Intake] -->|Read| B[File]
    A -->|Save| B
    linkStyle 0 stroke:blue,color:green
    linkStyle 1 stroke:red,color:purple`);
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement!;
    const width = Number(root.getAttribute("viewBox")!.split(" ")[2]);
    const { lines } = layoutMermaidInk(svg, 0, 0, width * scale);
    for (const [shaftPen, labelPen, side] of [
      ["BLUE", "GREEN", -1],
      ["RED", "MAGENTA", 1],
    ] as const) {
      // Arrowhead wings scale with the rest of the diagram.
      const shafts = lines.filter(
        ({ color, points }) => color.name === shaftPen && Math.abs(points[0]!.y - points.at(-1)!.y) > 20 * scale,
      );
      expect(shafts).toHaveLength(1);
      const shaft = shafts[0]!.points;
      const segments = shaft.slice(1).map((b, i) => ({ a: shaft[i]!, b }));
      const letters = lines.filter(({ color }) => color.name === labelPen).flatMap(({ points }) => points);
      expect(letters.length).toBeGreaterThan(0);
      const gaps = letters.map(({ x, y }) => {
        const segment = segments.find(({ a, b }) => y >= Math.min(a.y, b.y) && y <= Math.max(a.y, b.y) && a.y !== b.y)!;
        const { a, b } = segment;
        const shaftX = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
        return side * (x - shaftX);
      });
      const nearest = Math.min(...gaps);
      const ys = letters.map(({ y }) => y);
      expect(nearest).toBeGreaterThan(scale);
      // Within ten SVG units at notebook scale and one letter's height at compact sizes.
      const maxGap = Math.min(16, Math.max(...ys) - Math.min(...ys));
      expect(nearest).toBeLessThanOrEqual(maxGap);
    }
  },
);

test("the rendered chart uses the lettering's pen weight for hatching, bar borders, data lines and markers", () => {
  const chart = diagram(
    '<g class="bar-plot-0"><rect x="20" y="15" width="110" height="70" fill="blue"/></g>' +
      '<g class="line-plot-1"><path d="M25 65L115 30" stroke="black" fill="none"/></g>' +
      '<text x="135" y="60" fill="red">Notes</text>',
  );
  const { lines } = layoutMermaidInk(chart, 0, 0, 200);
  const tree = readTree(serializeLayeredRm([{ name: "Chart", lines }]));
  const page = new DOMParser().parseFromString(renderSvg(tree, { paperSize: [200, 100] }).svg, "image/svg+xml");
  const strokes = Array.from(page.getElementsByTagName("polyline"));
  const widths = (pen: string) =>
    strokes.filter((p) => p.getAttribute("stroke") === pen).map((p) => Number(p.getAttribute("stroke-width")));
  const lettering = widths("#ff0000");
  expect(lettering.length).toBeGreaterThan(0);
  for (const marks of [widths("#0000ff"), widths("#000000")]) {
    expect(marks.length).toBeGreaterThan(1);
    expect(Math.min(...marks)).toBeGreaterThanOrEqual(Math.min(...lettering));
    expect(Math.max(...marks)).toBeLessThanOrEqual(Math.max(...lettering));
  }
});

test("bar hatching crosses both arms of overlaid data markers at distinguishable angles", () => {
  // Different inks let us measure the marks independently where the line crosses the bar.
  const chart = diagram(
    '<g class="bar-plot-0"><rect x="18" y="8" width="162" height="83" fill="black"/></g>' +
      '<g class="line-plot-1"><path d="M36 56L92 38L152 61" stroke="blue" fill="none"/></g>',
  );
  const strokes = layoutMermaidInk(chart, 0, 0, 200).lines.map(({ color, points }) => {
    const dx = points.at(-1)!.x - points[0]!.x;
    const dy = points.at(-1)!.y - points[0]!.y;
    return { color: color.name, length: Math.hypot(dx, dy), angle: Math.atan(dy / dx) };
  });
  const hatches = strokes.filter((s) => s.color === "BLACK" && s.length > 30);
  const arms = strokes.filter((s) => s.color === "BLUE" && s.length < 24);
  expect(hatches.length).toBeGreaterThan(3);
  const hatchAngle = hatches.reduce((sum, s) => sum + s.angle, 0) / hatches.length;
  for (const direction of [-1, 1]) {
    const family = arms.filter((s) => Math.sign(s.angle) === direction);
    expect(family).toHaveLength(3);
    const armAngle = family.reduce((sum, s) => sum + s.angle, 0) / family.length;
    const crossingAngle = Math.acos(Math.abs(Math.cos(armAngle - hatchAngle)));
    expect((crossingAngle * 180) / Math.PI).toBeGreaterThan(12);
  }
});

test("preserves the filled and hollow meanings of UML markers", () => {
  const svg = renderMermaidSvg("classDiagram\nWhole *-- Part\nTeam o-- Member");
  const markers = [...svg.matchAll(/<path class="marker (composition|aggregation)"[^>]*\/>/g)];
  expect(markers.length).toBe(2);
  const strokes = Object.fromEntries(
    markers.map(([path, name]) => [name, layoutMermaidInk(diagram(path), 0, 0, 200).lines.length]),
  );
  expect(strokes.composition).toBeGreaterThan(strokes.aggregation!);
});

test("keeps a full-width XY axis on its ticks after fitting it to a notebook page", () => {
  const svg =
    '<svg viewBox="0 0 700 60" aria-roledescription="xychart"><g class="bottom-axis">' +
    '<g class="axis-line"><path d="M10 30H690" stroke="black"/></g>' +
    '<g class="ticks"><path d="M350 30v5" stroke="black"/></g></g></svg>';
  const [axis, tick] = layoutMermaidInk(svg, 0, 0, 1120).lines;
  expect(tick!.points[0]!.y).toBeCloseTo(48);
  expect(axis!.points.every((p) => Math.abs(p.y - 48) <= 2.5)).toBe(true);
});

test("keeps distinct hatching on pie slices and their corresponding legend keys", () => {
  const svg = renderMermaidSvg('pie\n "Work" : 60\n "Rest" : 40');
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement!;
  const swatch = root.getElementsByTagName("rect")[0]!;
  const x = Number(swatch.getAttribute("x"));
  const end = x + Number(swatch.getAttribute("width"));
  const { lines } = layoutMermaidInk(svg, 0, 0, Number(root.getAttribute("viewBox")!.split(" ")[2]));
  for (const pen of ["BLUE", "BLACK"]) {
    const diagonalStrokes = lines.filter((line) => {
      const a = line.points.at(0)!,
        b = line.points.at(-1)!;
      return line.color.name === pen && Math.abs(a.x - b.x) > 4 && Math.abs(a.y - b.y) > 4;
    });
    expect(diagonalStrokes.some((line) => line.points.every((p) => p.x < x - 10))).toBe(true);
    expect(diagonalStrokes.some((line) => line.points.every((p) => p.x >= x - 1 && p.x < end + 1))).toBe(true);
  }
});

test("honors hidden groups and inline paint and draws the same strokes on regeneration", () => {
  const shape = '<g style="color:red;stroke:currentColor;fill:none"><path d="M20 10h70"/></g>';
  const hidden =
    '<defs><circle r="10"/></defs><g style="display:none"><text>Skip</text></g><circle visibility="hidden" r="20"/>';
  const first = layoutMermaidInk(diagram(hidden + shape), 0, 0, 200);
  expect(first.lines).toEqual(layoutMermaidInk(diagram(shape), 0, 0, 200).lines);
  expect(first.lines.every((l) => l.color.name === "RED")).toBe(true);
  expect(() => layoutMermaidInk("<svg/>", 0, 0, 200)).toThrow("invalid diagram dimensions");
});

test("draws weighted Sankey ribbons through the space between nodes", () => {
  const svg = renderMermaidSvg("sankey-beta\nA,B,4\nA,C,2\nB,D,4\nC,D,2");
  const { lines } = layoutMermaidInk(svg, 0, 0, 600);
  const middle = lines.flatMap((line) => line.points.filter((p) => p.x > 140 && p.x < 160));
  expect(middle.some((p) => p.y > 25 && p.y < 170)).toBe(true);
  expect(middle.some((p) => p.y > 280 && p.y < 360)).toBe(true);
  expect(lines.some((line) => line.color.name === "BLUE")).toBe(true);
});

test("both decision branches remain continuous curved pen strokes attached to the diamond after serialization", () => {
  const svg = renderMermaidSvg(`flowchart TD
    A[Arrive] --> B{Gate open?}
    B -->|Yes| C[Start survey]
    B -->|No| D[Call ranger]
    style B stroke:blue`);
  const page = layoutMermaidInk(svg, 0, 0, 1120);
  const lines = readBlocks(serializeLayeredRm([{ name: "Diagram", lines: page.lines }])).flatMap((block) =>
    block.kind === "sceneLineItem" && block.item.value ? [block.item.value] : [],
  );
  const borders = lines
    .filter((line) => line.color.name === "BLUE")
    .flatMap(({ points }) => points.slice(1).map((b, i) => ({ a: points[i]!, b })));
  for (const direction of [-1, 1]) {
    const branches = lines.filter((line) => {
      const start = line.points[0]!;
      const end = line.points.at(-1)!;
      return line.color.name === "BLACK" && (end.x - start.x) * direction > 45 && end.y - start.y > 75;
    });
    expect(branches).toHaveLength(1);
    const points = branches[0]!.points;
    const start = points[0]!;
    const end = points.at(-1)!;
    const width = end.x - start.x;
    const height = end.y - start.y;
    const length = Math.hypot(width, height);
    const bow = Math.max(...points.map((p) => Math.abs(width * (p.y - start.y) - height * (p.x - start.x)) / length));
    expect(bow).toBeGreaterThan(6);
    const distance = Math.min(
      ...borders.map(({ a, b }) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = ((start.x - a.x) * dx + (start.y - a.y) * dy) / (dx * dx + dy * dy || 1);
        const clamped = Math.max(0, Math.min(1, t));
        return Math.hypot(start.x - a.x - clamped * dx, start.y - a.y - clamped * dy);
      }),
    );
    expect(distance).toBeLessThanOrEqual(1.5);
  }
});

test("the shaft and both wings meet the drawn target border after clipping and native serialization", () => {
  for (const marker of ["M100,90l-4,-8h8Z", "M160,120l8,-4v8Z", "M100,150l4,8h-8Z", "M40,120l-8,4v-8Z"]) {
    const svg = `<svg viewBox="0 0 200 200" aria-roledescription="flowchart">
      <g class="flowchart-link"><path class="marker" d="${marker}" fill="black"/></g>
      <g class="node"><rect x="40" y="90" width="120" height="60" fill="white" stroke="blue"/></g>
    </svg>`;
    const { lines } = layoutMermaidInk(svg, 0, 0, 300);
    const scene = readBlocks(serializeLayeredRm([{ name: "Diagram", lines }])).flatMap((block) =>
      block.kind === "sceneLineItem" && block.item.value ? [block.item.value] : [],
    );
    const tips = scene.filter((line) => line.color.name === "BLACK").map((line) => line.points.at(-1)!);
    const outline = scene.filter((line) => line.color.name === "BLUE").slice(0, 4);
    expect(tips).toHaveLength(3);
    for (const tip of tips) {
      const distances = outline.flatMap(({ points }) =>
        points.slice(1).map((b, i) => {
          const a = points[i]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((tip.x - a.x) * dx + (tip.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(tip.x - a.x - t * dx, tip.y - a.y - t * dy);
        }),
      );
      expect(Math.min(...distances)).toBeLessThan(0.01);
      expect(Math.hypot(tip.x - tips[0]!.x, tip.y - tips[0]!.y)).toBeLessThan(0.01);
    }
  }
});
