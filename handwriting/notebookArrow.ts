import { checkStyle, streamWriter } from "@mermaid-js/core/svg";
import { createTheme, DEFAULT_THEME, loadedTheme } from "@mermaid-js/core/theme";
import { arrowheads, marker } from "@mermaid-js/shared/svg/arrowheads";
import { pointsOnPath } from "points-on-path";
import { labelAnchor } from "./layoutMermaidFlowchart.ts";
import type { INotebookArrow, INotebookNode } from "./parseNotebookDiagram.ts";
import type { Point2D } from "./types.ts";

const HEAD = { ...arrowheads(createTheme(loadedTheme(DEFAULT_THEME)!)), gap: 0, length: 7, width: 8 };
const DASHED = checkStyle(["stroke-dasharray:6 4"]).shape;

export function sampleNotebookPath(path: string): Point2D[] {
  const source = path.trim();
  if (!/^[Mm]/.test(source) || /[MmZz]/.test(source.slice(1))) {
    throw new Error("arrow path must be one open SVG path starting with M");
  }
  if (/[^aAcChHlLmMqQsStTvVeE0-9+.,\s-]/.test(source)) {
    throw new Error("invalid arrow path: use SVG drawing commands and numbers only");
  }
  try {
    let extent = 1;
    for (const match of source.matchAll(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[Ee][-+]?\d+)?/g)) {
      extent = Math.max(extent, Math.abs(Number(match[0])));
    }
    if (extent > Number.MAX_SAFE_INTEGER) throw new Error("coordinate is out of range");
    const tolerance = 0.12 * Math.max(1, extent / 4096) ** 2;
    const points = pointsOnPath(source, tolerance)[0] ?? [];
    const distinct = points.filter((p, i) => i === 0 || distance(p, points[i - 1]!) > 0.01);
    if (distinct.length < 2 || !distinct.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) {
      throw new Error("draw a segment between two distinct positions");
    }
    return distinct;
  } catch (error) {
    throw new Error(`invalid arrow path: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function center(node: INotebookNode): Point2D {
  return [node.x + node.width / 2, node.y + node.height / 2];
}

function boundary(node: INotebookNode, destination: Point2D): Point2D {
  const [x, y] = center(node);
  const dx = destination[0] - x,
    dy = destination[1] - y;
  const rx = (Math.abs(dx) * 2) / node.width,
    ry = (Math.abs(dy) * 2) / node.height;
  const ratio = node.kind === "decision" ? rx + ry : Math.max(rx, ry);
  if (!ratio) throw new Error(`arrow needs a direction at node "${node.id}"; move the waypoint away from its center`);
  return [x + dx / ratio, y + dy / ratio];
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function toward(a: Point2D, b: Point2D, amount: number): Point2D {
  const t = amount / distance(a, b);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// A free decision branch leaves the sloping side and enters the target on a facing edge.
function decisionCurve(source: INotebookNode, target: INotebookNode, siblings: Point2D[]) {
  if (source.kind !== "decision") return;
  const [sx, sy] = center(source),
    [tx, ty] = center(target);
  const dx = tx - sx,
    dy = ty - sy;
  const vertical = Math.abs(dx) < Math.abs(dy) * 1.75;
  const centered = vertical ? Math.abs(dx) < source.width / 3 : Math.abs(dy) < source.height / 3;
  const across = vertical ? 0 : 1;
  const origin = vertical ? sx : sy;
  let side = Math.sign(vertical ? dx : dy);
  if (centered) {
    const sibling = siblings.find((p) => Math.abs(p[across] - origin) > 1);
    if (!sibling) return;
    side = Math.sign(origin - sibling[across]);
  }
  const start: Point2D = [
    sx + ((vertical ? side : Math.sign(dx)) * source.width) / 4,
    sy + ((vertical ? Math.sign(dy) : side) * source.height) / 4,
  ];
  const end = boundary(target, vertical ? [tx, sy] : [sx, ty]);
  const bow = side === (Bun.hash.crc32(source.id) & 1 ? -1 : 1) ? 0.15 : 0.55;
  let control: Point2D = vertical
    ? [end[0], start[1] + (end[1] - start[1]) * bow]
    : [start[0] + (end[0] - start[0]) * bow, end[1]];
  if (centered) {
    // Round the outside of the fork before turning in to the centered card.
    const reach = side * Math.min(18, distance(start, end) / 4);
    control = vertical ? [start[0] + reach, (start[1] + end[1]) / 2] : [(start[0] + end[0]) / 2, start[1] + reach];
  }
  if (!distance(start, control) || !distance(end, control)) return;
  return streamWriter()
    .path()
    .moveTo(...start)
    .quadTo(...control, ...end)
    .done();
}

function labelSvg(
  arrow: INotebookArrow,
  samples: readonly Point2D[],
  source: INotebookNode,
  target: INotebookNode,
  nodes: ReadonlyMap<string, INotebookNode>,
): string {
  if (!arrow.label) return "";
  let at = arrow.labelAt;
  let align = arrow.labelAlign;
  let baseline = "alphabetic";
  if (!at) {
    const path = samples.map(([x, y]) => ({ x, y }));
    const { x, y, nx, ny } = labelAnchor(path, 0.5)!;
    if (Math.abs(nx) < 0.2) {
      at = [x, y - 8];
    } else {
      // A slant takes its caption on the upper side. Parallel vertical lanes use the outside.
      let side = ny ? -Math.sign(ny * nx) : Math.sign(x - center(source)[0]);
      if (!side) {
        let nearest = Infinity;
        for (const node of nodes.values()) {
          if (node === source || node === target) continue;
          const offset = x - center(node)[0];
          if (offset && Math.abs(offset) < nearest) {
            nearest = Math.abs(offset);
            side = Math.sign(offset);
          }
        }
      }
      side ||= 1;
      if (align === "middle") align = side < 0 ? "end" : "start";
      at = [x + side * 6, y - (Math.abs(ny) > 0.2 ? 6 : 0)];
      baseline = Math.abs(ny) > 0.2 ? "alphabetic" : "middle";
    }
  }
  return `<g class="edgeLabel"><text x="${at[0]}" y="${at[1]}" font-size="13" text-anchor="${align}" dominant-baseline="${baseline}" fill="black">${Bun.escapeHTML(arrow.label)}</text></g>`;
}

function automaticPath(
  arrow: INotebookArrow,
  nodes: ReadonlyMap<string, INotebookNode>,
  arrows: readonly INotebookArrow[],
) {
  const source = nodes.get(arrow.from)!,
    target = nodes.get(arrow.to)!;
  if (!arrow.via.length && source.kind === "decision") {
    const siblings = arrows
      .filter((other) => other !== arrow && other.from === source.id)
      .map((other) => other.via[0] ?? center(nodes.get(other.to)!));
    const curve = decisionCurve(source, target, siblings);
    if (curve) return curve;
  }
  const route = [
    boundary(source, arrow.via[0] ?? center(target)),
    ...arrow.via,
    boundary(target, arrow.via.at(-1) ?? center(source)),
  ].filter((p, i, all) => i === 0 || distance(p, all[i - 1]!) > 0.01);
  if (route.length < 2)
    throw new Error(`arrow from "${source.id}" to "${target.id}" needs space between its endpoints`);
  const path = streamWriter()
    .path()
    .moveTo(...route[0]!);
  for (let i = 1; i < route.length - 1; i++) {
    const corner = route[i]!,
      before = route[i - 1]!,
      after = route[i + 1]!;
    // Let the pen turn across more of a short leg. Unequal setbacks keep the
    // bend from reading as a circular elbow, and leave room for the next turn.
    const entry = Math.min(46, distance(before, corner) * 0.44);
    const exit = Math.min(40, distance(after, corner) * 0.49);
    path.lineTo(...toward(corner, before, entry)).quadTo(...corner, ...toward(corner, after, exit));
  }
  return path.lineTo(...route.at(-1)!).done();
}

// Trim across as many samples as the head needs. A tight curve may have several
// in the last seven units; their spacing must not determine the size of the head.
function shortenForHead(route: Point2D[], length: number) {
  const tip = route.at(-1)!,
    previous = route.at(-2)!;
  const run = distance(tip, previous);
  const dx = (tip[0] - previous[0]) / run,
    dy = (tip[1] - previous[1]) / run;
  let trimmed = 0;
  while (trimmed < length && route.length > 1) {
    const removed = route.pop()!;
    trimmed += distance(removed, route.at(-1)!);
  }
  const base: Point2D = [tip[0] - dx * length, tip[1] - dy * length];
  if (distance(base, route.at(-1)!) > 0.01) route.push(base);
  return { x: tip[0], y: tip[1], dx, dy };
}

export function notebookArrowSvg(
  arrow: INotebookArrow,
  nodes: ReadonlyMap<string, INotebookNode>,
  arrows: readonly INotebookArrow[] = [],
): { shaft: string; label: string } {
  const source = nodes.get(arrow.from)!,
    target = nodes.get(arrow.to)!;
  const samples = sampleNotebookPath(arrow.path ?? automaticPath(arrow, nodes, arrows));
  const length = samples.reduce((sum, p, i) => sum + (i ? distance(p, samples[i - 1]!) : 0), 0);
  const headLength = Math.min(HEAD.length, length / 3);
  const route = samples.slice();
  const tips = [shortenForHead(route, headLength)];
  if (arrow.twoWay) {
    route.reverse();
    tips.push(shortenForHead(route, headLength));
    route.reverse();
  }
  const writer = streamWriter();
  const path = writer.path().moveTo(...route[0]!);
  for (const point of route.slice(1)) path.lineTo(...point);
  writer.open("g", { class: "flowchart-link" });
  writer.leaf("path", { d: path.done(), stroke: "currentColor", fill: "none", ...(arrow.dashed ? DASHED : {}) });
  for (const tip of tips) {
    marker(
      writer,
      "arrow_point",
      tip,
      { fill: "currentColor" },
      { ...HEAD, length: headLength, width: (headLength * HEAD.width) / HEAD.length },
    );
  }
  writer.close();
  return { shaft: writer.finish(), label: labelSvg(arrow, samples, source, target, nodes) };
}
