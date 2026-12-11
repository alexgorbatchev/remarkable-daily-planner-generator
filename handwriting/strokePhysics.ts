import { Pen, PenColor, crdtId, type Line, type Point } from "rmscene-ts";
import { DEFAULT_HAND_STYLE, TAU } from "./constants.ts";
import type { SeededRng } from "./SeededRng.ts";
import type { IHandStyle, Point2D, Stroke2D } from "./types.ts";

export function createHandStyle(overrides: Partial<IHandStyle> = {}): IHandStyle {
  return { ...DEFAULT_HAND_STYLE, ...overrides };
}

export function createLine(style: IHandStyle, points: readonly Point[], thicknessScale: number): Line {
  return {
    kind: "line",
    color: { value: PenColor[style.color], name: style.color },
    tool: { value: Pen[style.tool], name: style.tool },
    points,
    thicknessScale,
    startingLength: 0,
    timestamp: crdtId(0, 0),
  };
}

export function catmullRomSample(pts: Stroke2D, samplesPerSeg = 8): Point2D[] {
  if (pts.length <= 2) {
    if (pts.length === 2) {
      const p0 = pts[0];
      const p1 = pts[1];
      if (!p0 || !p1) return [...pts];
      const out: Point2D[] = [];
      for (let i = 0; i <= samplesPerSeg; i++) {
        const t = i / samplesPerSeg;
        out.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
      }
      return out;
    }
    return [...pts];
  }

  const first = pts[0];
  const second = pts[1];
  const last = pts[pts.length - 1];
  const prevLast = pts[pts.length - 2];
  if (!first || !second || !last || !prevLast) return [...pts];

  const ext: Point2D[] = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...pts,
    [2 * last[0] - prevLast[0], 2 * last[1] - prevLast[1]],
  ];

  const out: Point2D[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = ext[i];
    const p1 = ext[i + 1];
    const p2 = ext[i + 2];
    const p3 = ext[i + 3];
    if (!p0 || !p1 || !p2 || !p3) continue;
    const startJ = i === 0 ? 0 : 1;
    for (let j = startJ; j <= samplesPerSeg; j++) {
      const t = j / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  return out;
}

export function pointsToRm(
  sampled: Stroke2D,
  rng: SeededRng,
  bowPx: number,
  wavePx: number,
  endJitterPx: number,
  basePressure?: number,
  baseWidth?: number,
): Point[] {
  const first = sampled[0];
  if (!first) return [];
  if (sampled.length < 2) {
    return [{ x: first[0], y: first[1], speed: 8, direction: 0, width: 8, pressure: 180 }];
  }

  const last = sampled[sampled.length - 1] ?? first;
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const len = Math.hypot(dx, dy);
  const [nx, ny] = len > 1e-4 ? [-dy / len, dx / len] : [0, 1];

  const bow = rng.gauss(0, bowPx);
  const waveAmp = rng.gauss(0, wavePx);
  const wavePhase = rng.uniform(0, TAU);
  const sErrX = rng.gauss(0, endJitterPx);
  const sErrY = rng.gauss(0, endJitterPx);
  const eErrX = rng.gauss(0, endJitterPx);
  const eErrY = rng.gauss(0, endJitterPx);

  const bp = basePressure ?? rng.randint(155, 210);
  const bw = baseWidth ?? rng.choice([7, 8, 8, 9]);

  const count = sampled.length;
  const raw: Array<{ x: number; y: number; speed: number; width: number; pressure: number }> = [];

  for (let i = 0; i < count; i++) {
    const point = sampled[i];
    if (!point) continue;
    const [px, py] = point;
    const t = i / Math.max(1, count - 1);
    const arch = Math.sin(Math.PI * t);
    const wave = Math.sin(TAU * t + wavePhase) * arch;
    const ox = nx * (bow * arch + waveAmp * wave) + sErrX * (1 - t) + eErrX * t;
    const oy = ny * (bow * arch + waveAmp * wave) + sErrY * (1 - t) + eErrY * t;

    let pressureFactor: number;
    let speed: number;
    if (t < 0.14) {
      pressureFactor = 0.88 + 0.18 * (t / 0.14);
      speed = Math.trunc(6 + 14 * (t / 0.14));
    } else if (t > 0.85) {
      pressureFactor = 1.06 - 0.28 * ((t - 0.85) / 0.15);
      speed = Math.trunc(20 - 12 * ((t - 0.85) / 0.15));
    } else {
      pressureFactor = 1.0 + 0.06 * Math.sin(Math.PI * t) + rng.uniform(-0.04, 0.04);
      speed = Math.trunc(18 + rng.randint(-4, 5));
    }

    raw.push({
      x: px + ox,
      y: py + oy,
      speed,
      width: Math.max(5, Math.min(14, bw + (t < 0.12 ? 1 : 0))),
      pressure: Math.max(60, Math.min(255, Math.trunc(bp * pressureFactor))),
    });
  }

  return raw.map((pt, i) => {
    const nextPt = raw[Math.min(i + 1, raw.length - 1)] ?? pt;
    const prevPt = raw[Math.max(0, i - 1)] ?? pt;
    const angle = Math.atan2(nextPt.y - prevPt.y, nextPt.x - prevPt.x);
    const normalizedAngle = ((angle % TAU) + TAU) % TAU;
    return { ...pt, direction: Math.trunc((normalizedAngle / TAU) * 255) & 0xff };
  });
}
