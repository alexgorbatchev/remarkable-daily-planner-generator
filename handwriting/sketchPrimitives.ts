import { Pen, PenColor, crdtId, type Line, type Point } from "rmscene-ts";
import { PAPER_PRO_HIGHLIGHT_RGBA, TAU } from "./constants.ts";
import { measureTextWidth, renderArchitecturalText } from "./renderArchitecturalText.ts";
import type { SeededRng } from "./SeededRng.ts";
import { catmullRomSample, createHandStyle, createLine, pointsToRm } from "./strokePhysics.ts";
import type {
  CheckboxMarkKind,
  HighlightTone,
  IArrowOptions,
  IBoxOptions,
  IHandStyle,
  ILineSketchOptions,
  Point2D,
  Stroke2D,
} from "./types.ts";

export function sketchLine(
  p0: Point2D,
  p1: Point2D,
  style: IHandStyle,
  rng: SeededRng,
  options: ILineSketchOptions = {},
): Line[] {
  const { overshootPx = 0, bowScale = 1.0, hasDoublePass = false } = options;
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return [];
  const ux = dx / len;
  const uy = dy / len;
  const passes = hasDoublePass ? 2 : 1;
  const out: Line[] = [];

  for (let pass = 0; pass < passes; pass++) {
    const ovStart = overshootPx ? rng.uniform(overshootPx * 0.5, overshootPx * 1.35) : 0;
    const ovEnd = overshootPx ? rng.uniform(overshootPx * 0.6, overshootPx * 1.45) : 0;
    const start: Point2D = [p0[0] - ux * ovStart + rng.gauss(0, 1), p0[1] - uy * ovStart + rng.gauss(0, 1)];
    const end: Point2D = [p1[0] + ux * ovEnd + rng.gauss(0, 1), p1[1] + uy * ovEnd + rng.gauss(0, 1)];
    const steps = Math.max(8, Math.min(28, Math.trunc(len / 18)));
    const sampled = catmullRomSample([start, end], steps);
    const bow = Math.min(6.0, Math.max(1.2, len * 0.011)) * bowScale;
    const rmPoints = pointsToRm(sampled, rng, bow, bow * 0.35, 1.2, pass === 0 ? 175 : 135);
    out.push(createLine(style, rmPoints, style.thickness * (pass === 0 ? 1.0 : 0.78)));
  }
  return out;
}

export function sketchDoubleUnderline(p0: Point2D, p1: Point2D, style: IHandStyle, rng: SeededRng, gapPx = 8): Line[] {
  const out = sketchLine(p0, p1, style, rng, { overshootPx: 4, bowScale: 0.55 });
  const p0b: Point2D = [p0[0] + rng.uniform(-2, 4), p0[1] + gapPx];
  const p1b: Point2D = [p1[0] - rng.uniform(10, 26), p1[1] + gapPx + rng.uniform(-1, 1.5)];
  const secondStyle = createHandStyle({ ...style, thickness: style.thickness * 0.82 });
  out.push(...sketchLine(p0b, p1b, secondStyle, rng, { overshootPx: 3, bowScale: 0.5 }));
  return out;
}

export function sketchCurve(
  controlPts: Stroke2D,
  style: IHandStyle,
  rng: SeededRng,
  samplesPerSeg = 12,
  bowPx = 2.0,
): Line {
  const sampled = catmullRomSample(controlPts, samplesPerSeg);
  const rmPoints = pointsToRm(sampled, rng, bowPx, bowPx * 0.4, 1.0);
  return createLine(style, rmPoints, style.thickness * rng.uniform(0.95, 1.05));
}

export function sketchDashedCurve(
  controlPts: Stroke2D,
  style: IHandStyle,
  rng: SeededRng,
  dashPx = 22,
  gapPx = 15,
): Line[] {
  const dense = catmullRomSample(controlPts, 22);
  const first = dense[0];
  if (!first) return [];

  const out: Line[] = [];
  let current: Point2D[] = [first];
  let accumulated = 0;
  let isDrawing = true;
  let target = dashPx * rng.uniform(0.85, 1.15);

  for (const pt of dense.slice(1)) {
    const prev = current[current.length - 1] ?? pt;
    accumulated += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    if (isDrawing) {
      current.push(pt);
      if (accumulated >= target) {
        if (current.length >= 2) {
          out.push(createLine(style, pointsToRm(current, rng, 1.0, 0.4, 0.8), style.thickness * 0.92));
        }
        current = [pt];
        accumulated = 0;
        isDrawing = false;
        target = gapPx * rng.uniform(0.85, 1.15);
      }
    } else {
      current = [pt];
      if (accumulated >= target) {
        accumulated = 0;
        isDrawing = true;
        target = dashPx * rng.uniform(0.85, 1.15);
      }
    }
  }
  if (isDrawing && current.length >= 2) {
    out.push(createLine(style, pointsToRm(current, rng, 1.0, 0.4, 0.8), style.thickness * 0.92));
  }
  return out;
}

export function sketchArrowhead(tip: Point2D, angleRad: number, style: IHandStyle, rng: SeededRng, size = 18): Line[] {
  const spreadL = (rng.uniform(24, 31) * Math.PI) / 180;
  const spreadR = (rng.uniform(24, 31) * Math.PI) / 180;
  const lenL = size * rng.uniform(0.92, 1.12);
  const lenR = size * rng.uniform(0.9, 1.1);
  const wingL: Point2D = [tip[0] - Math.cos(angleRad - spreadL) * lenL, tip[1] - Math.sin(angleRad - spreadL) * lenL];
  const wingR: Point2D = [tip[0] - Math.cos(angleRad + spreadR) * lenR, tip[1] - Math.sin(angleRad + spreadR) * lenR];
  return [
    ...sketchLine(wingL, tip, style, rng, { overshootPx: 1.5, bowScale: 0.6 }),
    ...sketchLine(wingR, tip, style, rng, { overshootPx: 1.5, bowScale: 0.6 }),
  ];
}

export function sketchArrow(
  controlPts: Stroke2D,
  style: IHandStyle,
  rng: SeededRng,
  options: IArrowOptions = {},
): Line[] {
  const { isDashed = false, headSize = 18 } = options;
  const out: Line[] = [];
  if (isDashed) {
    out.push(...sketchDashedCurve(controlPts, style, rng));
  } else if (controlPts.length === 2 && controlPts[0] && controlPts[1]) {
    out.push(...sketchLine(controlPts[0], controlPts[1], style, rng, { overshootPx: 0, bowScale: 1.1 }));
  } else {
    out.push(sketchCurve(controlPts, style, rng, 12, 2.2));
  }

  const dense = catmullRomSample(controlPts, 12);
  const pPrev = dense[Math.max(0, dense.length - 3)];
  const pTip = dense[dense.length - 1];
  if (pPrev && pTip) {
    const angle = Math.atan2(pTip[1] - pPrev[1], pTip[0] - pPrev[0]);
    out.push(...sketchArrowhead(pTip, angle, style, rng, headSize));
  }
  return out;
}

export function sketchArchBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  label: string,
  style: IHandStyle,
  rng: SeededRng,
  options: IBoxOptions = {},
): Line[] {
  const { sublabel, hasHatchShadow = true, hasDoublePass = false } = options;
  const out: Line[] = [];
  const edgeOpts: ILineSketchOptions = { overshootPx: 8.0, bowScale: 1.0, hasDoublePass };
  out.push(...sketchLine([x0, y0], [x1, y0], style, rng, edgeOpts));
  out.push(...sketchLine([x1, y0], [x1, y1], style, rng, edgeOpts));
  out.push(...sketchLine([x1, y1], [x0, y1], style, rng, edgeOpts));
  out.push(...sketchLine([x0, y1], [x0, y0], style, rng, edgeOpts));

  if (hasHatchShadow) {
    const shadowStyle = createHandStyle({ ...style, thickness: style.thickness * 0.62 });
    const depth = 11.0;
    const step = 11.5;
    for (let hx = x0 + 9; hx < x1 + depth - 5; hx += step) {
      out.push(
        ...sketchLine(
          [hx, y1 + 2],
          [hx + depth * rng.uniform(0.72, 0.85), y1 + depth * rng.uniform(0.85, 1.05)],
          shadowStyle,
          rng,
          { bowScale: 0.25 },
        ),
      );
    }
    for (let hy = y0 + 11; hy < y1 - 3; hy += step) {
      out.push(
        ...sketchLine(
          [x1 + 2, hy],
          [x1 + depth * rng.uniform(0.85, 1.05), hy + depth * rng.uniform(0.72, 0.85)],
          shadowStyle,
          rng,
          { bowScale: 0.25 },
        ),
      );
    }
  }

  const boxW = x1 - x0;
  const boxH = y1 - y0;
  const labelWidth = measureTextWidth(label, style, true);
  const tx = x0 + Math.max(14, (boxW - labelWidth) * 0.5);
  const ty = sublabel ? y0 + boxH * 0.22 : y0 + (boxH - style.capHeight) * 0.46;
  out.push(
    ...renderArchitecturalText(label, tx, ty, boxW - 16, style, {
      seed: rng.randint(1, 99999),
      isAllCaps: true,
    }).lines,
  );

  if (sublabel) {
    const subStyle = createHandStyle({
      ...style,
      capHeight: style.capHeight * 0.66,
      smallCapRatio: 0.8,
      thickness: style.thickness * 0.82,
    });
    const subWidth = measureTextWidth(sublabel, subStyle, false);
    const sx = x0 + Math.max(12, (boxW - subWidth) * 0.5);
    const sy = y0 + boxH * 0.62;
    out.push(
      ...renderArchitecturalText(sublabel, sx, sy, boxW - 16, subStyle, {
        seed: rng.randint(1, 99999),
        isAllCaps: false,
      }).lines,
    );
  }

  return out;
}

export function sketchCylinder(
  cx: number,
  y0: number,
  rx: number,
  height: number,
  label: string,
  style: IHandStyle,
  rng: SeededRng,
): Line[] {
  const ry = rx * 0.24;
  const out: Line[] = [];
  const topPts: Point2D[] = Array.from({ length: 17 }, (_, i) => {
    const angle = (i * TAU) / 16;
    return [cx + rx * Math.cos(angle), y0 + ry * Math.sin(angle)];
  });
  out.push(sketchCurve(topPts, style, rng, 4, 1.4));
  out.push(...sketchLine([cx - rx, y0], [cx - rx, y0 + height], style, rng, { overshootPx: 2 }));
  out.push(...sketchLine([cx + rx, y0], [cx + rx, y0 + height], style, rng, { overshootPx: 2 }));

  const botPts: Point2D[] = Array.from({ length: 11 }, (_, i) => {
    const angle = Math.PI - (i * Math.PI) / 10;
    return [cx + rx * Math.cos(angle), y0 + height + ry * Math.sin(angle)];
  });
  out.push(sketchCurve(botPts, style, rng, 4, 1.4));

  const midPts: Point2D[] = Array.from({ length: 11 }, (_, i) => {
    const angle = Math.PI - (i * Math.PI) / 10;
    return [cx + rx * 0.98 * Math.cos(angle), y0 + height * 0.34 + ry * 0.85 * Math.sin(angle)];
  });
  out.push(sketchCurve(midPts, createHandStyle({ ...style, thickness: style.thickness * 0.72 }), rng, 4, 1.0));

  const labelStyle = createHandStyle({ ...style, capHeight: style.capHeight * 0.92 });
  const labelWidth = measureTextWidth(label, labelStyle, true);
  out.push(
    ...renderArchitecturalText(label, cx - labelWidth * 0.5, y0 + height * 0.56, rx * 1.9, labelStyle, {
      seed: rng.randint(1, 99999),
      isAllCaps: true,
    }).lines,
  );
  return out;
}

export function sketchCalloutCircle(
  cx: number,
  cy: number,
  radius: number,
  num: string,
  style: IHandStyle,
  rng: SeededRng,
): Line[] {
  const pts: Point2D[] = Array.from({ length: 15 }, (_, i) => {
    const angle = -Math.PI * 0.4 + (i * TAU * 1.06) / 14;
    return [
      cx + radius * Math.cos(angle) * rng.uniform(0.95, 1.05),
      cy + radius * Math.sin(angle) * rng.uniform(0.95, 1.05),
    ];
  });
  const numStyle = createHandStyle({ ...style, capHeight: radius * 1.05 });
  return [
    sketchCurve(pts, style, rng, 4, 1.0),
    ...renderArchitecturalText(num, cx - radius * 0.32, cy - radius * 0.52, radius * 2, numStyle, {
      seed: rng.randint(1, 99999),
      isAllCaps: true,
    }).lines,
  ];
}

export function makeHighlight(
  x0: number,
  x1: number,
  centerY: number,
  tone: HighlightTone,
  rng: SeededRng,
  width = 54,
): Line {
  const steps = Math.max(8, Math.trunc((x1 - x0) / 36));
  const points: Point[] = Array.from({ length: steps }, (_, i) => {
    const t = i / Math.max(1, steps - 1);
    return {
      x: x0 + (x1 - x0) * t,
      y: centerY + Math.sin(t * TAU) * 1.8 + rng.gauss(0, 0.9),
      speed: 14,
      direction: 0,
      width,
      pressure: 200,
    };
  });
  return {
    kind: "line",
    color: { value: PenColor.HIGHLIGHT, name: "HIGHLIGHT" },
    tool: { value: Pen.HIGHLIGHTER_2, name: "HIGHLIGHTER_2" },
    points,
    thicknessScale: 1.45,
    startingLength: 0,
    timestamp: crdtId(0, 0),
    colorRgba: PAPER_PRO_HIGHLIGHT_RGBA[tone],
  };
}

export function markCheckbox(
  kind: CheckboxMarkKind,
  centerX: number,
  centerY: number,
  style: IHandStyle,
  rng: SeededRng,
  halfSize = 13.5,
): Line[] {
  const out: Line[] = [
    ...sketchLine([centerX - halfSize, centerY - halfSize], [centerX + halfSize, centerY - halfSize], style, rng, {
      overshootPx: 2,
      bowScale: 0.6,
    }),
    ...sketchLine([centerX + halfSize, centerY - halfSize], [centerX + halfSize, centerY + halfSize], style, rng, {
      overshootPx: 2,
      bowScale: 0.6,
    }),
    ...sketchLine([centerX + halfSize, centerY + halfSize], [centerX - halfSize, centerY + halfSize], style, rng, {
      overshootPx: 2,
      bowScale: 0.6,
    }),
    ...sketchLine([centerX - halfSize, centerY + halfSize], [centerX - halfSize, centerY - halfSize], style, rng, {
      overshootPx: 2,
      bowScale: 0.6,
    }),
  ];

  if (kind === "x") {
    out.push(
      ...sketchLine(
        [centerX - halfSize + 2, centerY - halfSize + 2],
        [centerX + halfSize - 2, centerY + halfSize - 2],
        style,
        rng,
        { overshootPx: 1.5, bowScale: 0.5 },
      ),
      ...sketchLine(
        [centerX + halfSize - 2, centerY - halfSize + 2],
        [centerX - halfSize + 2, centerY + halfSize - 2],
        style,
        rng,
        { overshootPx: 1.5, bowScale: 0.5 },
      ),
    );
  } else if (kind === "filled") {
    for (let offset = -halfSize + 3; offset <= halfSize - 2; offset += 5.5) {
      const yStart = Math.max(centerY - halfSize + 2, Math.min(centerY + halfSize - 2, centerY + offset));
      const yEnd = Math.max(centerY - halfSize + 2, Math.min(centerY + halfSize - 2, centerY + offset - 7));
      out.push(
        ...sketchLine([centerX - halfSize + 2, yStart], [centerX + halfSize - 2, yEnd], style, rng, {
          overshootPx: 0.5,
          bowScale: 0.3,
        }),
      );
    }
  }

  return out;
}
