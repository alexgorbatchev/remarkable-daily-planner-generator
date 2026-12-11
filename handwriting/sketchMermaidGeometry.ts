import type { Element } from "@xmldom/xmldom";
import { hachureLines, type Polygon } from "hachure-fill";
import { pointsOnPath } from "points-on-path";
import type { Line, Point } from "rmscene-ts";
import type { SeededRng } from "./SeededRng.ts";
import { sketchArrowhead, sketchCurve, sketchDashedCurve, sketchLine } from "./sketchPrimitives.ts";
import { catmullRomSample, createLine, pointsToRm } from "./strokePhysics.ts";
import type { IHandStyle, Point2D, Stroke2D } from "./types.ts";

export interface IFlowchartJoint {
  readonly port: Point2D;
  readonly end: "start" | "tip";
  snapped?: Point2D;
}

export function attachFlowchartJoint(line: Line, joint: IFlowchartJoint): Line {
  const at = joint.snapped;
  if (!at) return line;
  const first = line.points[0]!;
  const anchor = joint.end === "tip" ? line.points.at(-1)! : first;
  // Blend short marker strokes into their common tip, keeping their bases on the shaft.
  // Fade a shaft's correction near its start so the rest of its pen gesture stays intact.
  const points = line.points.map((p, i) => {
    const weight =
      joint.end === "tip"
        ? i / (line.points.length - 1)
        : Math.max(0, 1 - Math.hypot(p.x - first.x, p.y - first.y) / 12);
    return { ...p, x: p.x + weight * (at[0] - anchor.x), y: p.y + weight * (at[1] - anchor.y) };
  });
  return { ...line, points };
}

export function applyPenWeight(line: Line): Line {
  // Native ink stores the nib width at each sample, including the taper as the pen lifts.
  return {
    ...line,
    points: line.points.map((p) => ({
      ...p,
      width: Math.round(p.width * line.thicknessScale * 2.4 * (0.55 + 0.45 * (p.pressure / 180))),
    })),
  };
}

export interface IMermaidGeometryPaint {
  readonly style: IHandStyle;
  readonly outline?: boolean;
  readonly hatch?: boolean;
  readonly hatchAngle?: number;
  readonly hatchGap?: number;
  readonly dashed?: boolean;
  readonly pointMarks?: boolean;
  readonly boxShadow?: boolean;
  readonly measured?: boolean;
  readonly flowchartJoints?: Map<Point, IFlowchartJoint>;
}

function shapePath(element: Element): string {
  const attr = (name: string) => element.getAttribute(name);
  const n = (name: string) => Number.parseFloat(attr(name) ?? "0");
  switch (element.localName) {
    case "path":
      return attr("d") ?? "";
    case "line":
      return `M${n("x1")} ${n("y1")}L${n("x2")} ${n("y2")}`;
    case "polyline":
    case "polygon": {
      const points = attr("points")?.trim();
      return points ? `M${points}${element.localName === "polygon" ? "Z" : ""}` : "";
    }
    case "circle":
    case "ellipse": {
      const cx = n("cx");
      const cy = n("cy");
      const rx = n(element.localName === "circle" ? "r" : "rx");
      const ry = n(element.localName === "circle" ? "r" : "ry");
      if (rx <= 0 || ry <= 0) return "";
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 1 ${2 * rx} 0a${rx} ${ry} 0 1 1 ${-2 * rx} 0Z`;
    }
    case "rect": {
      const x = n("x");
      const y = n("y");
      const w = n("width");
      const h = n("height");
      if (w <= 0 || h <= 0) return "";
      const rx = Math.min(w / 2, n(attr("rx") === null ? "ry" : "rx"));
      const ry = Math.min(h / 2, n(attr("ry") === null ? "rx" : "ry"));
      if (rx <= 0 || ry <= 0) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      const arc = `a${rx} ${ry} 0 0 1`;
      return `M${x + rx} ${y}h${w - 2 * rx}${arc} ${rx} ${ry}v${h - 2 * ry}${arc} ${-rx} ${ry}h${2 * rx - w}${arc} ${-rx} ${-ry}v${2 * ry - h}${arc} ${rx} ${-ry}Z`;
    }
    default:
      return "";
  }
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Move the pen's touchdown along the edge it hit. Moving it in page coordinates
// instead would leave white wedges at corners or put ink inside a cutout.
function slideAlongEdge(tip: Point2D, travel: number, contours: readonly Stroke2D[], closed = true): Point2D {
  let closest = Infinity;
  let result = tip;
  for (const contour of contours) {
    for (let i = 0; i < (closed ? contour.length : contour.length - 1); i++) {
      const start = contour[i]!;
      const end = contour[(i + 1) % contour.length]!;
      const dx = end[0] - start[0];
      const dy = end[1] - start[1];
      const length = Math.hypot(dx, dy);
      if (!length) continue;
      const along = ((tip[0] - start[0]) * dx + (tip[1] - start[1]) * dy) / length;
      const clipped = Math.max(0, Math.min(length, along));
      const miss = Math.hypot(tip[0] - start[0] - (dx * clipped) / length, tip[1] - start[1] - (dy * clipped) / length);
      if (miss >= closest) continue;
      closest = miss;
      const moved = Math.max(0, Math.min(length, clipped + travel)) / length;
      result = [start[0] + dx * moved, start[1] + dy * moved];
    }
  }
  return result;
}

function sketchHatching(contours: readonly Stroke2D[], paint: IMermaidGeometryPaint, rng: SeededRng): Line[] {
  // Clip the full family of parallel strokes against every contour, including holes.
  // The clipping library rounds to its own integer grid. Keep that grid below the radius of a pen tip.
  const precision = 8;
  const polygons: Polygon[] = contours
    .filter((c) => c.length >= 3)
    .map((c) => c.map(([x, y]) => [x * precision, y * precision]));
  const lines: Line[] = [];
  const gap = paint.hatchGap ?? 13;
  // Closely packed marks represent a solid UML marker. Keep its silhouette dense.
  const angle = (paint.hatchAngle ?? 45) + (gap > 3 ? rng.uniform(-4, 4) : 0);
  for (const [from, to] of hachureLines(polygons, Math.max(1, Math.round(gap * precision)), angle)) {
    const a: Point2D = [from[0] / precision, from[1] / precision];
    const b: Point2D = [to[0] / precision, to[1] / precision];
    const length = distance(a, b);
    if (length < 1.5) continue;
    const drift = gap > 3 ? Math.min(gap * 0.58, length * 0.13) : 0;
    const start = drift ? slideAlongEdge(a, rng.uniform(-drift, drift), contours) : a;
    const end = drift ? slideAlongEdge(b, rng.uniform(-drift, drift), contours) : b;
    const samples = catmullRomSample([start, end], Math.max(4, Math.ceil(length / 12)));
    const bow = Math.min(2.8, length * 0.014, gap * 0.2);
    const points = pointsToRm(samples, rng, bow, bow * 0.48, 0);
    const weight = gap > 3 ? rng.uniform(0.6, 0.77) : 0.83;
    lines.push(createLine(paint.style, points, paint.style.thickness * weight));
  }
  return lines;
}

// A plotted value gets a small, bounded bow. Three controls keep both anchors exact
// and the peak at the middle control regardless of stroke length or pen seed.
function measuredEdge(start: Point2D, end: Point2D, rng: SeededRng): Point[] {
  const length = distance(start, end);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const offset = rng.uniform(-1, 1) * Math.min(2.5, length * 0.065);
  const t = rng.uniform(0.38, 0.62);
  const middle: Point2D = [start[0] + t * dx - (dy / length) * offset, start[1] + t * dy + (dx / length) * offset];
  const samples = catmullRomSample([start, middle, end], Math.max(2, Math.ceil(length / 24)));
  samples[samples.length - 1] = end;
  return pointsToRm(samples, rng, 0, 0, 0);
}

function sketchJoinedPerimeter(contour: Stroke2D, paint: IMermaidGeometryPaint, rng: SeededRng): Line {
  const points: Point[] = [];
  for (let i = 1; i < contour.length; i++) {
    const start = contour[i - 1]!;
    const end = contour[i]!;
    const length = distance(start, end);
    const bow = Math.min(4, length * 0.014);
    const edge = paint.measured
      ? measuredEdge(start, end, rng)
      : pointsToRm(catmullRomSample([start, end], Math.max(1, Math.ceil(length / 12))), rng, bow, bow * 0.5, 0);
    points.push(...edge.slice(i === 1 ? 0 : 1));
  }
  return createLine(paint.style, points, paint.style.thickness);
}

function sketchOutline(contour: Stroke2D, hasCurves: boolean, paint: IMermaidGeometryPaint, rng: SeededRng): Line[] {
  if (contour.length < 2) return [];
  if (paint.measured && !hasCurves && !paint.dashed) {
    return contour
      .slice(1)
      .map((end, i) => createLine(paint.style, measuredEdge(contour[i]!, end, rng), paint.style.thickness));
  }
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const [x, y] of contour) {
    xMin = Math.min(xMin, x);
    xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
  }
  const width = xMax - xMin;
  const height = yMax - yMin;
  // Lean a node around its centre so the existing ports still meet its border.
  const isNode =
    !paint.pointMarks &&
    !paint.dashed &&
    Math.min(width, height) >= 45 &&
    distance(contour[0]!, contour.at(-1)!) < 0.01;
  const lean = isNode ? rng.uniform(-1, 1) * Math.min(0.075, 12 / height) : 0;
  const slope = isNode ? rng.uniform(-1, 1) * Math.min(0.045, 10 / width) : 0;
  const cx = (xMin + xMax) / 2;
  const cy = (yMin + yMax) / 2;
  const points: Stroke2D = isNode ? contour.map(([x, y]) => [x + (y - cy) * lean, y + (x - cx) * slope]) : contour;
  let lines: Line[];
  if (!paint.dashed && !hasCurves) {
    lines = points
      .slice(1)
      .flatMap((p, i) =>
        sketchLine(points[i]!, p, paint.style, rng, { overshootPx: isNode ? 3.8 : 0, bowScale: isNode ? 1.6 : 0.95 }),
      );
  } else {
    // Give long straight runs their own controls so a spline cannot cut across a tight corner.
    const controls = [points[0]!];
    for (const [i, end] of points.slice(1).entries()) {
      const start = points[i]!;
      const steps = Math.max(1, Math.ceil(distance(start, end) / 12));
      for (let j = 1; j <= steps; j++) {
        controls.push([start[0] + (j / steps) * (end[0] - start[0]), start[1] + (j / steps) * (end[1] - start[1])]);
      }
    }
    lines = paint.dashed
      ? sketchDashedCurve(controls, paint.style, rng, 13, 8)
      : [sketchCurve(controls, paint.style, rng, 2, isNode ? 3.2 : 1.8)];
  }
  // Pick up a short section of one edge on a second, lighter pass.
  if (isNode && Math.max(width, height) >= 80) {
    const edge = rng.choice(lines).points;
    const begin = Math.floor(edge.length * rng.uniform(0.08, 0.45));
    const count = Math.max(3, Math.round(edge.length * rng.uniform(0.22, 0.37)));
    const controls = edge.slice(begin, begin + count).map(({ x, y }): Point2D => [x, y]);
    const correction = sketchCurve(controls, paint.style, rng, 2, 2.7);
    lines.push({ ...correction, thicknessScale: paint.style.thickness * 0.7 });
  }
  return lines;
}

function sketchPointMark([x, y]: Point2D, style: IHandStyle, rng: SeededRng): Line[] {
  return [
    ...sketchLine([x - 5, y - 5], [x + 5, y + 5], style, rng, { bowScale: 0.2 }),
    ...sketchLine([x - 5, y + 5], [x + 5, y - 5], style, rng, { bowScale: 0.2 }),
  ];
}

function sketchBoxShadow(edges: Line[], style: IHandStyle, rng: SeededRng): Line[] {
  const marks: Line[] = [];
  // A rect's second stroke runs down its right side, the third goes back across its base.
  for (const [index, start, stop] of [
    [1, 0.75, 0.96],
    [2, 0.04, 0.4],
  ] as const) {
    const edge = edges[index]?.points;
    if (!edge) continue;
    const span = Math.hypot(edge.at(-1)!.x - edge[0]!.x, edge.at(-1)!.y - edge[0]!.y);
    for (let t = start; t <= stop; t += rng.uniform(8, 12) / span) {
      const at = (edge.length - 1) * t;
      const a = edge[Math.floor(at)]!;
      const b = edge[Math.ceil(at)]!;
      const mix = at - Math.floor(at);
      const x = a.x + mix * (b.x - a.x);
      const y = a.y + mix * (b.y - a.y);
      const depth = rng.uniform(6.5, 10.5);
      const samples = catmullRomSample(
        [
          [x, y],
          [x + depth * rng.uniform(0.78, 1.15), y + depth],
        ],
        4,
      );
      marks.push(createLine(style, pointsToRm(samples, rng, 0.65, 0.2, 0), style.thickness * 0.76));
    }
  }
  return marks;
}

export function sketchMermaidGeometry(
  element: Element,
  project: (point: Point2D) => Point2D,
  paint: IMermaidGeometryPaint,
  rng: SeededRng,
): Line[] {
  const path = shapePath(element);
  if (!path) return [];
  const contours = pointsOnPath(path, 1.2).map((points) =>
    points.map(project).filter((p, i, all) => i === 0 || distance(p, all[i - 1]!) > 0.01),
  );
  const marker = element.getAttribute("class");
  const triangle = contours[0];
  // Sequence half-arrowheads have only a fill; retain their asymmetric silhouette.
  const isArrowPoint = marker === "marker" || (marker === "arrowhead" && element.hasAttribute("stroke-width"));
  if (isArrowPoint && triangle?.length === 4 && distance(triangle[0]!, triangle[3]!) < 0.01) {
    // Flowchart marker paths start at the tip. Sequence polygons put the tip second.
    const [a, b, c] = [triangle[0]!, triangle[1]!, triangle[2]!];
    const tip = marker === "marker" ? a : b;
    const wing = marker === "marker" ? b : a;
    const base: Point2D = [(c[0] + wing[0]) / 2, (c[1] + wing[1]) / 2];
    const angle = Math.atan2(tip[1] - base[1], tip[0] - base[0]);
    // Flowchart shafts stop at the original filled triangle's base. Join them to the new open tip.
    const shaft = marker === "marker" ? sketchLine(base, tip, paint.style, rng, { bowScale: 0.15 }) : [];
    const ink = [...shaft, ...sketchArrowhead(tip, angle, paint.style, rng, Math.max(7, distance(wing, tip)))].map(
      applyPenWeight,
    );
    // Clipping the tip against an opaque box may replace the last sample. The first survives.
    for (const line of ink) paint.flowchartJoints?.set(line.points[0]!, { port: tip, end: "tip" });
    return ink;
  }
  const lines: Line[] = [];
  const boundaries: Stroke2D[] = [];
  for (const points of contours) {
    if (
      paint.hatch &&
      paint.outline !== false &&
      !paint.dashed &&
      points.length >= 3 &&
      distance(points[0]!, points.at(-1)!) < 0.01
    ) {
      const perimeter = sketchJoinedPerimeter(points, paint, rng);
      boundaries.push(perimeter.points.map(({ x, y }) => [x, y]));
      lines.push(perimeter);
    } else {
      boundaries.push(points);
      if (paint.outline !== false) {
        // Keep a sampled flowchart shaft in one pen stroke, including its two anchors.
        const hasCurves =
          /[acqst]/i.test(path) ||
          (paint.flowchartJoints !== undefined && element.localName === "path" && !marker && points.length > 2);
        const outline = sketchOutline(points, hasCurves, paint, rng);
        lines.push(...outline);
        if (paint.boxShadow && element.localName === "rect" && !hasCurves && !paint.dashed && !paint.hatch) {
          lines.push(...sketchBoxShadow(outline, paint.style, rng));
        }
      }
    }
    if (paint.pointMarks) lines.push(...points.flatMap((p) => sketchPointMark(p, paint.style, rng)));
  }
  const ink = (paint.hatch ? [...sketchHatching(boundaries, paint, rng), ...lines] : lines).map(applyPenWeight);
  const contour = contours[0];
  const first = ink[0]?.points[0];
  if (paint.flowchartJoints && contour?.length && first) {
    if (element.localName === "path" && !marker) {
      paint.flowchartJoints.set(first, { port: contour[0]!, end: "start" });
    } else if (element.localName === "polygon" || element.localName === "rect") {
      // Mermaid draws the connectors first. Use the actual outline, excluding shadows and retraces.
      const sideCount = /[acqst]/i.test(path) || paint.hatch ? 1 : contour.length - 1;
      const sides = lines.slice(0, sideCount).map((line) => line.points.map((p): Point2D => [p.x, p.y]));
      for (const joint of paint.flowchartJoints.values()) {
        if (distance(joint.port, slideAlongEdge(joint.port, 0, [contour])) > 0.1) continue;
        joint.snapped = slideAlongEdge(joint.port, 0, sides, false);
      }
    }
  }
  return ink;
}
