import type { Element } from "@xmldom/xmldom";
import { hachureLines, type Polygon } from "hachure-fill";
import { pointsOnPath } from "points-on-path";
import type { Line, Point } from "rmscene-ts";
import type { SeededRng } from "./SeededRng.ts";
import { sketchArrowhead, sketchCurve, sketchDashedCurve, sketchLine } from "./sketchPrimitives.ts";
import { catmullRomSample, createLine, pointsToRm } from "./strokePhysics.ts";
import type { IHandStyle, Point2D, Stroke2D } from "./types.ts";

export interface IMermaidGeometryPaint {
  readonly style: IHandStyle;
  readonly outline?: boolean;
  readonly hatch?: boolean;
  readonly hatchAngle?: number;
  readonly hatchGap?: number;
  readonly dashed?: boolean;
  readonly pointMarks?: boolean;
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

function sketchHatching(contours: readonly Stroke2D[], paint: IMermaidGeometryPaint, rng: SeededRng): Line[] {
  // Clip the full family of parallel strokes against every contour, including holes.
  // The clipping library rounds to its own integer grid. Keep that grid below the radius of a pen tip.
  const precision = 8;
  const polygons: Polygon[] = contours
    .filter((c) => c.length >= 3)
    .map((c) => c.map(([x, y]) => [x * precision, y * precision]));
  const lines: Line[] = [];
  const gap = Math.max(1, Math.round((paint.hatchGap ?? 13) * precision));
  for (const [from, to] of hachureLines(polygons, gap, paint.hatchAngle ?? 45)) {
    const a: Point2D = [from[0] / precision, from[1] / precision];
    const b: Point2D = [to[0] / precision, to[1] / precision];
    const length = distance(a, b);
    if (length < 1.5) continue;
    const samples = catmullRomSample([a, b], Math.max(4, Math.ceil(length / 12)));
    // Lock the endpoints to the clipping edges; give the middle of each stroke a slight bow.
    const points = pointsToRm(samples, rng, 0.55, 0.18, 0);
    lines.push(createLine(paint.style, points, paint.style.thickness * 0.83));
  }
  return lines;
}

function sketchJoinedPerimeter(contour: Stroke2D, style: IHandStyle, rng: SeededRng): Line {
  const points: Point[] = [];
  for (let i = 1; i < contour.length; i++) {
    const start = contour[i - 1]!;
    const end = contour[i]!;
    const length = distance(start, end);
    const samples = catmullRomSample([start, end], Math.max(1, Math.ceil(length / 12)));
    const bow = Math.min(1.15, length * 0.005);
    const edge = pointsToRm(samples, rng, bow, bow * 0.3, 0);
    points.push(...edge.slice(i === 1 ? 0 : 1));
  }
  return createLine(style, points, style.thickness);
}

function sketchOutline(points: Stroke2D, hasCurves: boolean, paint: IMermaidGeometryPaint, rng: SeededRng): Line[] {
  if (points.length < 2) return [];
  if (!paint.dashed && !hasCurves) {
    return points.slice(1).flatMap((p, i) => sketchLine(points[i]!, p, paint.style, rng, { bowScale: 0.65 }));
  }
  // Give long straight runs their own controls so a spline cannot cut across a tight corner.
  const controls = [points[0]!];
  for (const [i, end] of points.slice(1).entries()) {
    const start = points[i]!;
    const steps = Math.max(1, Math.ceil(distance(start, end) / 12));
    for (let j = 1; j <= steps; j++) {
      controls.push([start[0] + (j / steps) * (end[0] - start[0]), start[1] + (j / steps) * (end[1] - start[1])]);
    }
  }
  return paint.dashed
    ? sketchDashedCurve(controls, paint.style, rng, 13, 8)
    : [sketchCurve(controls, paint.style, rng, 2, 1.25)];
}

function sketchPointMark([x, y]: Point2D, style: IHandStyle, rng: SeededRng): Line[] {
  return [
    ...sketchLine([x - 5, y - 5], [x + 5, y + 5], style, rng, { bowScale: 0.2 }),
    ...sketchLine([x - 5, y + 5], [x + 5, y - 5], style, rng, { bowScale: 0.2 }),
  ];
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
    return [...shaft, ...sketchArrowhead(tip, angle, paint.style, rng, Math.max(7, distance(wing, tip)))];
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
      const perimeter = sketchJoinedPerimeter(points, paint.style, rng);
      boundaries.push(perimeter.points.map(({ x, y }) => [x, y]));
      lines.push(perimeter);
    } else {
      boundaries.push(points);
      if (paint.outline !== false) lines.push(...sketchOutline(points, /[acqst]/i.test(path), paint, rng));
    }
    if (paint.pointMarks) lines.push(...points.flatMap((p) => sketchPointMark(p, paint.style, rng)));
  }
  if (paint.hatch) return [...sketchHatching(boundaries, paint, rng), ...lines];
  return lines;
}
