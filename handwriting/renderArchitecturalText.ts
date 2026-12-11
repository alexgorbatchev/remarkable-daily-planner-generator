import type { Line } from "rmscene-ts";
import { GLYPHS, KERNING_PAIRS } from "./constants.ts";
import { SeededRng } from "./SeededRng.ts";
import { catmullRomSample, createLine, pointsToRm } from "./strokePhysics.ts";
import type { IHandStyle, IRenderTextOptions, IRenderTextResult, Point2D, Stroke2D } from "./types.ts";

function transformGlyphStroke(
  stroke: Stroke2D,
  originX: number,
  baselineY: number,
  height: number,
  widthScale: number,
  slantRad: number,
  tiltRad: number,
): Point2D[] {
  const cosT = Math.cos(-tiltRad);
  const sinT = Math.sin(-tiltRad);
  const tanS = Math.tan(slantRad);
  return stroke.map(([gx, gy]) => {
    const lx = gx * height * widthScale;
    const ly = (gy - 1.0) * height;
    const rx = lx * cosT - ly * sinT;
    const ry = lx * sinT + ly * cosT;
    const sx = rx - ry * tanS;
    return [originX + sx, baselineY + ry];
  });
}

export function measureTextWidth(text: string, style: IHandStyle, isAllCaps = false): number {
  const capH = style.capHeight;
  let total = 0;
  let prevUpper = "";
  for (const ch of text) {
    if (ch === " ") {
      total += capH * style.wordSpace;
      prevUpper = "";
      continue;
    }
    const upper = ch.toUpperCase();
    const glyph = GLYPHS[upper];
    const advance = glyph ? glyph.advance : 0.55;
    const isSmall = !isAllCaps && ch !== upper && ch === ch.toLowerCase();
    const height = capH * (isSmall ? style.smallCapRatio : 1.0);
    const kern = (KERNING_PAIRS[prevUpper + upper] ?? 0) * height;
    total += advance * height + style.tracking * capH + kern;
    prevUpper = upper;
  }
  return Math.max(0, total - style.tracking * capH);
}

export function renderArchitecturalText(
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  style: IHandStyle,
  options: IRenderTextOptions = {},
): IRenderTextResult {
  const { seed = 42, isAllCaps = false } = options;
  const rng = new SeededRng(seed);
  const capH = style.capHeight;

  const wrapped: Array<{ text: string; indent: number }> = [];
  for (const rawPara of text.split("\n")) {
    if (!rawPara.trim()) {
      wrapped.push({ text: "", indent: 0 });
      continue;
    }
    const stripped = rawPara.trimStart();
    const indentPx = (rawPara.length - stripped.length) * capH * 0.45;
    const isBullet = /^[-•→*]/.test(stripped);
    const contIndent = indentPx + (isBullet ? capH * 0.95 : 0);

    let current = "";
    let currentIndent = indentPx;
    for (const word of stripped.split(" ")) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && measureTextWidth(candidate, style, isAllCaps) > maxWidth - currentIndent) {
        wrapped.push({ text: current, indent: currentIndent });
        current = word;
        currentIndent = contIndent;
      } else {
        current = candidate;
      }
    }
    if (current) wrapped.push({ text: current, indent: currentIndent });
  }

  const lines: Line[] = [];
  let curY = y + capH;

  for (const { text: lineText, indent: indentPx } of wrapped) {
    if (!lineText) {
      curY += capH * style.lineHeight * 0.55;
      continue;
    }

    let curX = x + indentPx + rng.gauss(0, capH * 0.08);
    const lineSlope = rng.gauss(-0.004, 0.0035);
    let baselineWalk = 0;
    let prevUpper = "";

    for (const ch of lineText) {
      if (ch === " ") {
        curX += capH * style.wordSpace * rng.uniform(0.9, 1.12);
        baselineWalk = baselineWalk * 0.6 + rng.gauss(0, capH * style.baselineDrift * 0.4);
        prevUpper = "";
        continue;
      }

      const upper = ch.toUpperCase();
      const glyph = GLYPHS[upper];
      if (!glyph) {
        curX += capH * 0.45;
        prevUpper = "";
        continue;
      }

      const isSmall = !isAllCaps && ch !== upper && ch === ch.toLowerCase();
      const baseH = capH * (isSmall ? style.smallCapRatio : 1.0);

      const heightVar = baseH * rng.uniform(1 - style.scaleJitter, 1 + style.scaleJitter);
      const widthVar = rng.uniform(1 - style.scaleJitter * 1.1, 1 + style.scaleJitter * 1.1);
      const slantRad = ((style.baseSlantDeg + rng.gauss(0, style.slantJitterDeg)) * Math.PI) / 180;
      const tiltRad = ((style.barTiltDeg + rng.gauss(0, 1.2)) * Math.PI) / 180;

      curX += (KERNING_PAIRS[prevUpper + upper] ?? 0) * baseH;
      baselineWalk = baselineWalk * 0.72 + rng.gauss(0, capH * style.baselineDrift * 0.45);
      const localBaseline = curY + baselineWalk + (curX - x) * lineSlope;

      for (const rawStroke of glyph.strokes) {
        let work: Point2D[] = [...rawStroke];
        if (work.length === 2) {
          const p0 = work[0];
          const p1 = work[1];
          if (p0 && p1) {
            const dx = p1[0] - p0[0];
            const dy = p1[1] - p0[1];
            const segLen = Math.hypot(dx, dy);
            if (segLen > 0.22) {
              const ux = dx / segLen;
              const uy = dy / segLen;
              const extStart = rng.uniform(0, style.overshoot) * segLen;
              const extEnd = rng.uniform(0.01, style.overshoot * 1.25) * segLen;
              work = [
                [p0[0] - ux * extStart, p0[1] - uy * extStart],
                [p1[0] + ux * extEnd, p1[1] + uy * extEnd],
              ];
            }
          }
        }

        const world = transformGlyphStroke(work, curX, localBaseline, heightVar, widthVar, slantRad, tiltRad);
        const sampled = catmullRomSample(world, 7);
        const rmPoints = pointsToRm(
          sampled,
          rng,
          style.bowAmount * heightVar,
          style.bowAmount * 0.35 * heightVar,
          0.014 * heightVar,
        );
        lines.push(createLine(style, rmPoints, style.thickness * rng.uniform(0.95, 1.06)));
      }

      curX += glyph.advance * baseH * widthVar + capH * style.tracking * rng.uniform(0.82, 1.18);
      prevUpper = upper;
    }

    curY += capH * style.lineHeight * rng.uniform(0.97, 1.04);
  }

  return { lines, endY: curY };
}
