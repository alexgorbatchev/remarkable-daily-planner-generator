import { DOMParser, type Document, type Element } from "@xmldom/xmldom";
import type { Line, PenColorName, Point } from "rmscene-ts";
import {
  applyToPoint,
  compose,
  fromDefinition,
  fromTransformAttribute,
  scale,
  translate,
  type Matrix,
} from "transformation-matrix";
import { clearInkRectangle, type IInkBounds } from "./clearInkRectangle.ts";
import { SeededRng } from "./SeededRng.ts";
import { attachFlowchartJoint, sketchMermaidGeometry, type IFlowchartJoint } from "./sketchMermaidGeometry.ts";
import { sketchMermaidRibbon } from "./sketchMermaidRibbon.ts";
import { sketchMermaidText } from "./sketchMermaidText.ts";
import { createHandStyle } from "./strokePhysics.ts";
import type { Point2D } from "./types.ts";

interface IMermaidInk {
  readonly lines: Line[];
  readonly height: number;
}

type Paint = Readonly<Record<string, string | undefined>>;
const PRESENTATION = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "fill-opacity",
  "stroke-opacity",
  "color",
  "font-size",
  "text-anchor",
  "dominant-baseline",
  "visibility",
  "display",
  "opacity",
];
const SERIES_COLORS: readonly PenColorName[] = ["BLACK", "BLUE", "GREEN", "RED"];
const HATCH_ANGLES = [45, -45, 20, -20, 70, -70, 0];
// Keep the bar hatching at an angle to both strokes of an overlaid data cross.
const BAR_HATCH_ANGLES = [-70, 70, -20, 20];

function useInkForBuiltinIcons(root: Element): void {
  // Mermaid's built-in icon pack hardcodes a blue tile with a white glyph in every theme.
  for (const group of root.getElementsByTagName("g")) {
    const tile = group.children[0];
    if (tile?.tagName !== "rect" || tile.getAttribute("fill") !== "#087ebf") continue;
    tile.setAttribute("fill", "black");
    for (const part of group.getElementsByTagName("*")) {
      for (const attr of ["fill", "stroke"]) {
        if (part.getAttribute(attr) === "#fff") part.setAttribute(attr, "black");
      }
    }
  }
}

function paintOf(element: Element, inherited: Paint): Paint {
  const paint = { ...inherited };
  delete paint.opacity;
  for (const name of PRESENTATION) {
    const value = element.getAttribute(name);
    if (value && value !== "inherit") paint[name] = value;
  }
  for (const declaration of element.getAttribute("style")?.split(";") ?? []) {
    const [name, value] = declaration.split(":");
    if (name && value) paint[name.trim()] = value.trim();
  }
  paint.opacity = String(Number(paint.opacity ?? 1) * Number(inherited.opacity ?? 1));
  return paint;
}

function penFor(value: string | undefined, paint: Paint, document: Document): PenColorName | undefined {
  let css = value === "currentColor" ? (paint.color ?? "black") : (value ?? "none");
  const gradient = /^url\(#([^)]+)\)$/.exec(css);
  if (gradient)
    css = document.getElementById(gradient[1]!)?.getElementsByTagName("stop")[0]?.getAttribute("stop-color") ?? "black";
  const rgba = Bun.color(css, "[rgba]");
  if (!Array.isArray(rgba) || rgba[3] === 0) return;
  const [r, g, b] = rgba;
  if (Math.min(r, g, b) === 255) return "WHITE";
  if (Math.max(r, g, b) - Math.min(r, g, b) < 12) return "BLACK";
  if (b > r && b >= g) return "BLUE";
  if (g > r && g > b) return "GREEN";
  if (r > b && g > b && g > 0.8 * r) return "YELLOW";
  return b > g ? "MAGENTA" : "RED";
}

function inkBounds(lines: readonly Line[]): IInkBounds {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const line of lines)
    for (const p of line.points) {
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      top = Math.min(top, p.y);
      bottom = Math.max(bottom, p.y);
    }
  return { left, right, top, bottom };
}

export function layoutMermaidInk(svg: string, left: number, top: number, width: number): IMermaidInk {
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = document.documentElement;
  if (!root || root.tagName !== "svg") throw new Error("expected a Mermaid SVG diagram");
  const [x, y, w, h] = root
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number) ?? [0, 0, Number(root.getAttribute("width")), Number(root.getAttribute("height"))];
  if (
    x === undefined ||
    y === undefined ||
    !w ||
    !h ||
    ![x, y, w, h, width].every(Number.isFinite) ||
    Math.min(w, h, width) <= 0
  ) {
    throw new Error("invalid diagram dimensions");
  }
  const zoom = Math.min(1.6, width / w);
  const height = h * zoom;
  if (height > 1872) throw new Error("diagram exceeds the page height");
  const drawWidth = w * zoom;
  const rng = new SeededRng(6941);
  const pieSlices = new Map<string, number>();
  const diagramType = root.getAttribute("aria-roledescription");
  const hasLineSeries = Array.from(root.getElementsByTagName("g")).some((group) =>
    /\bline-plot-\d+\b/.test(group.getAttribute("class") ?? ""),
  );
  if (diagramType === "architecture" || diagramType === "treeView") useInkForBuiltinIcons(root);
  const flowchartJoints = new Map<Point, IFlowchartJoint>();
  const isSankey = diagramType === "sankey";
  let lines: Line[] = [];

  function visit(element: Element, parent: Matrix, inherited: Paint, ancestors: string) {
    const tag = element.localName ?? element.tagName;
    if (["defs", "style", "title", "desc", "metadata"].includes(tag)) return;
    const paint = paintOf(element, inherited);
    if (paint.display === "none" || Number(paint.opacity) === 0) return;
    const transform = element.getAttribute("transform");
    const matrix = transform ? compose(parent, ...fromDefinition(fromTransformAttribute(transform))) : parent;
    const classes = ancestors + " " + (element.getAttribute("class") ?? "");
    if (tag === "svg" || tag === "g" || tag === "a") {
      const children = Array.from(element.children);
      // Mermaid blends translucent ribbons over text. With pen ink the ribbons go down first.
      if (isSankey && tag === "svg")
        children.sort(
          (a, b) => Number(b.getAttribute("class") === "links") - Number(a.getAttribute("class") === "links"),
        );
      for (const child of children) visit(child, matrix, paint, classes);
      return;
    }
    if (paint.visibility === "hidden") return;
    const project = ([px, py]: Point2D): Point2D => applyToPoint(matrix, [px, py]);
    const fill = Number(paint["fill-opacity"]) === 0 ? undefined : penFor(paint.fill, paint, document);
    const stroke =
      Number(paint["stroke-opacity"]) === 0 || Number(paint["stroke-width"]) === 0
        ? undefined
        : penFor(paint.stroke, paint, document);
    const isBranchLabel = diagramType === "flowchart" && /\bedgeLabel\b/.test(classes);
    if (isBranchLabel && tag === "rect") return;
    if (tag === "text") {
      if ((!fill && !stroke) || /\bsankey-label-bg\b/.test(classes)) return;
      const textLines = sketchMermaidText(
        element,
        parseFloat(paint["font-size"] ?? "16"),
        paint["text-anchor"] ?? "start",
        paint["dominant-baseline"] ?? "alphabetic",
        rng.randint(1, 0x7fffffff),
        fill && fill !== "WHITE" ? fill : "BLACK",
      ).map((line) => ({
        ...line,
        points: line.points.map((p) => ({ ...p, ...applyToPoint(matrix, p) })),
      }));
      if (textLines.length && (isBranchLabel || isSankey || /\b(slice|bar-plot-\d+|line-plot-\d+)\b/.test(classes))) {
        const b = inkBounds(textLines);
        lines = clearInkRectangle(lines, {
          left: b.left - 2,
          right: b.right + 2,
          top: b.top - 2,
          bottom: b.bottom + 2,
        });
      }
      lines.push(...textLines);
      return;
    }

    // Cut the gap where a label or filled box covers a connector drawn earlier.
    const opaque = Number(paint.opacity) >= 1 && Number(paint["fill-opacity"] ?? 1) >= 1;
    if (tag === "rect" && fill && opaque && lines.length && matrix.b === 0 && matrix.c === 0) {
      const rectX = Number(element.getAttribute("x")),
        rectY = Number(element.getAttribute("y"));
      const a = project([rectX, rectY]);
      const b = project([
        rectX + Number(element.getAttribute("width")),
        rectY + Number(element.getAttribute("height")),
      ]);
      lines = clearInkRectangle(lines, {
        left: Math.min(a[0], b[0]),
        right: Math.max(a[0], b[0]),
        top: Math.min(a[1], b[1]),
        bottom: Math.max(a[1], b[1]),
      });
    }
    const plot = /\b(bar|line)-plot-(\d+)\b/.exec(classes);
    const isPie = /\bmermaid-pie\b/.test(classes) && /\b(pieCircle|legend)\b/.test(classes);
    const isSwatch = tag === "rect" && /\blegend\b/.test(classes);
    const isDataFill = isPie || isSwatch || plot?.[1] === "bar";
    const isSolidMark = Boolean(
      fill && /\b(composition|dependency|state-start|end-state-inner|fork-join)\b/.test(classes),
    );
    let color = stroke && stroke !== "WHITE" ? stroke : fill;
    if (stroke === "BLACK" && fill && fill !== "WHITE") color = fill;
    let hatchIndex = 0;
    if (isPie) {
      const key = element.getAttribute("data-id") ?? element.parentElement?.getAttribute("data-id") ?? paint.fill ?? "";
      hatchIndex = pieSlices.get(key) ?? pieSlices.size;
      pieSlices.set(key, hatchIndex);
    } else if (color) {
      hatchIndex = Math.max(0, SERIES_COLORS.indexOf(color));
    }
    if (!color || color === "WHITE") return;
    const isLinePlot = plot?.[1] === "line";
    const hatchAngles = plot?.[1] === "bar" && hasLineSeries ? BAR_HATCH_ANGLES : HATCH_ANGLES;
    const style = createHandStyle({ color });
    if (isSankey && tag === "path" && /\blink\b/.test(classes)) {
      const ribbonWidth = Number.parseFloat(paint["stroke-width"] ?? "1");
      lines.push(...sketchMermaidRibbon(element, project, ribbonWidth, style, rng));
      return;
    }
    lines.push(
      ...sketchMermaidGeometry(
        element,
        project,
        {
          style,
          flowchartJoints:
            diagramType === "flowchart" &&
            (((tag === "rect" || tag === "polygon") && /\bnode\b/.test(classes)) ||
              (tag === "path" && /\bflowchart-link\b/.test(classes)))
              ? flowchartJoints
              : undefined,
          boxShadow:
            diagramType === "flowchart" &&
            tag === "rect" &&
            /\bnode\b/.test(element.parentElement?.getAttribute("class") ?? ""),
          measured: Boolean(plot) || (diagramType === "xychart" && /\b(?:bottom|left|right|top)-axis\b/.test(classes)),
          hatch: isDataFill || isSolidMark,
          hatchGap: isSolidMark ? 1.3 : undefined,
          hatchAngle: hatchAngles[hatchIndex % hatchAngles.length],
          pointMarks: isLinePlot,
          dashed: Boolean(paint["stroke-dasharray"] && paint["stroke-dasharray"] !== "none"),
        },
        rng,
      ),
    );
  }
  visit(root, compose(scale(zoom), translate(-x, -y)), { fill: "black" }, "");
  if (!lines.length) throw new Error("diagram contains no visible ink");

  if (flowchartJoints.size)
    lines = lines.map((line) => {
      const joint = flowchartJoints.get(line.points[0]!);
      return joint ? attachFlowchartJoint(line, joint) : line;
    });
  // Sketch overshoot and point marks can extend beyond Mermaid's typeset viewBox.
  const bounds = inkBounds(lines);
  const xMin = Math.min(0, bounds.left),
    yMin = Math.min(0, bounds.top);
  const fit = Math.min(
    drawWidth / (Math.max(drawWidth, bounds.right) - xMin),
    height / (Math.max(height, bounds.bottom) - yMin),
  );
  return {
    height,
    lines: lines.map((line) => ({
      ...line,
      points: line.points.map((p) => ({ ...p, x: left + (p.x - xMin) * fit, y: top + (p.y - yMin) * fit })),
    })),
  };
}
