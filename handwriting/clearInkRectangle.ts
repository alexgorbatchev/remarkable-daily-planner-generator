import type { Line, Point } from "rmscene-ts";

export interface IInkBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

// Return the part of the segment inside both the horizontal and the vertical slab.
function intersection(a: Point, b: Point, box: IInkBounds): [number, number] | undefined {
  let enter = 0;
  let exit = 1;
  for (const [start, delta, low, high] of [
    [a.x, b.x - a.x, box.left, box.right],
    [a.y, b.y - a.y, box.top, box.bottom],
  ] as const) {
    if (delta === 0) {
      if (start < low || start > high) return undefined;
    } else {
      const first = (low - start) / delta;
      const last = (high - start) / delta;
      enter = Math.max(enter, Math.min(first, last));
      exit = Math.min(exit, Math.max(first, last));
      if (enter >= exit) return undefined;
    }
  }
  return [enter, exit];
}

function pointAt(a: Point, b: Point, t: number): Point {
  return { ...a, x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

// Cut the underlying pen line itself so moving a label on paper never exposes a white patch.
export function clearInkRectangle(lines: Line[], box: IInkBounds): Line[] {
  return lines.flatMap((line) => {
    const points = line.points;
    if (
      points.every((p) => p.x < box.left) ||
      points.every((p) => p.x > box.right) ||
      points.every((p) => p.y < box.top) ||
      points.every((p) => p.y > box.bottom)
    )
      return [line];
    const pieces: Line[] = [];
    let part: Point[] = points[0] ? [points[0]] : [];
    for (let index = 1; index < points.length; index++) {
      const a = points[index - 1]!;
      const b = points[index]!;
      const cut = intersection(a, b, box);
      if (!cut) {
        if (!part.length) part.push(a);
        part.push(b);
        continue;
      }
      const [enter, exit] = cut;
      if (enter > 0) part.push(pointAt(a, b, enter));
      if (part.length > 1) pieces.push({ ...line, points: part });
      part = exit < 1 ? [pointAt(a, b, exit), b] : [];
    }
    if (part.length > 1) pieces.push({ ...line, points: part });
    return pieces;
  });
}
