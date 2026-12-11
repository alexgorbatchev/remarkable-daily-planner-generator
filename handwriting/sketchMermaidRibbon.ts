import type { Element } from "@xmldom/xmldom";
import { pointsOnPath } from "points-on-path";
import type { Line } from "rmscene-ts";
import type { SeededRng } from "./SeededRng.ts";
import { sketchMermaidGeometry } from "./sketchMermaidGeometry.ts";
import type { IHandStyle, Point2D } from "./types.ts";

export function sketchMermaidRibbon(
  element: Element,
  project: (point: Point2D) => Point2D,
  strokeWidth: number,
  style: IHandStyle,
  rng: SeededRng,
): Line[] {
  const path = element.getAttribute("d");
  if (!path || !(strokeWidth > 0)) return [];
  const center = pointsOnPath(path, 0.16, 0.06)[0] ?? [];
  const first = center[0];
  const last = center.at(-1);
  if (!first || !last || (first[0] === last[0] && first[1] === last[1])) return [];
  const slotStart = project(first);
  const slotEnd = project([first[0], first[1] + strokeWidth]);
  if (Math.hypot(slotStart[0] - slotEnd[0], slotStart[1] - slotEnd[1]) < 2) {
    return sketchMermaidGeometry(element, project, { style }, rng);
  }

  // Mermaid writes a constant-width cubic stroke with a horizontal tangent at
  // both nodes. Offset its centreline before projecting so scaled slots line up.
  const outline: Point2D[] = [];
  for (const [i, [x, y]] of center.entries()) {
    let nx = 0;
    let ny = 1;
    const prev = center[i - 1];
    const next = center[i + 1];
    if (prev && next) {
      const dx = next[0] - prev[0];
      const dy = next[1] - prev[1];
      const length = Math.hypot(dx, dy);
      nx = -dy / length;
      ny = dx / length;
    }
    outline[i] = [x - (nx * strokeWidth) / 2, y - (ny * strokeWidth) / 2];
    outline[2 * center.length - i - 1] = [x + (nx * strokeWidth) / 2, y + (ny * strokeWidth) / 2];
  }
  const band = element.ownerDocument!.createElement("polygon");
  band.setAttribute("points", outline.map(([x, y]) => `${x},${y}`).join(" "));
  const hatchAngle = first[1] > last[1] ? 48 : -48;
  return sketchMermaidGeometry(band, project, { style, hatch: true, hatchAngle }, rng);
}
