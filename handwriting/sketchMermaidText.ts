import { fontSizePx, tableMeasurer, type FontKey } from "@mermaid-js/core/text";
import { Resvg } from "@resvg/resvg-js";
import { DOMParser, type Element } from "@xmldom/xmldom";
import { pointsOnPath } from "points-on-path";
import type { Line, PenColorName } from "rmscene-ts";
import { GLYPHS } from "./constants.ts";
import { renderArchitecturalText } from "./renderArchitecturalText.ts";
import { SeededRng } from "./SeededRng.ts";
import { catmullRomSample, createHandStyle, createLine, pointsToRm } from "./strokePhysics.ts";
import type { IHandStyle, Point2D } from "./types.ts";

const FALLBACK_FONT = process.platform === "linux" ? "DejaVu Sans" : "Arial";

// Pen paths on a ten-unit cap height. Short letters start near 3 and land on 10.
const LOWERCASE_PATHS = {
  a: "M5.6 4.3C2.8 1.6 -.7 5.5 .6 8.8S5.6 9.1 5.7 4.1Q5.4 9.9 7.1 9.6",
  b: "M1.1 .2Q.1 5.4 .6 9.8C.6 7 2.5 2.4 5 3.8S6.4 10.6 2 9.7",
  c: "M5.7 4.2C2 1.5 -.6 6.2 .6 8.6Q2.3 11.3 5.9 8.7",
  d: "M5.6 4.3C2.3 1.8 -.8 6 .7 8.9S6.1 8.4 6.1 .2Q5.7 8.8 6.9 9.8",
  e: "M.3 6.9C2.7 7.1 6.8 5.4 5.3 3.8S-.1 3.9 .5 7.9Q1.2 11.7 6 8.9",
  f: "M.6 12.2C1.5 7.9 1.2 1.2 3.6 .1Q4.8 -.3 5.5 .9M.2 4.6L4.8 4.3",
  g: "M5.6 4.1C2.1 1.6 -.9 6.4 .8 8.8S5.9 7.7 5.9 4.1C5.7 8.4 7.4 14.9 3.8 14Q2.2 14 1.4 12.8",
  h: "M1.3 .2Q.4 5.3 .6 9.8C1.1 7.8 3 2.9 5 3.5S5.1 8.7 6.1 9.7",
  i: "M1.1 4.2Q.7 8.9 1.6 9.6M1.4 1.3L1.55 .95",
  j: "M2.7 4C2.1 7.5 4.3 15.8 .2 13.6M2.8 1.2L3 .9",
  k: "M1 .2Q.5 5.7 .7 9.9M5.6 3.5L1.2 7Q3.2 8.3 6 9.9",
  l: "M.8 8.2C2.1 4.5 3.4 .1 2.4 -.1S-.2 4.2 .6 8.1Q1.1 10.5 2.8 9.5",
  m: "M.3 3.8Q1.2 6.1 .6 9.9C1.4 6.1 3.1 2.3 4.8 3.9Q5.7 4.7 5.2 9.7C6 5.5 8.2 2.8 9.7 4.2Q10.4 5.4 10.1 9.8",
  n: "M.4 3.6Q1.1 5.4 .6 9.9C1.5 7.2 3.6 2.4 5.3 3.7S5.4 8.2 6.3 9.8",
  o: "M3.8 3.6C.1 2.6 -.8 8.4 1.9 9.7S7.1 7.2 5.7 4.5Q5 3.1 3.3 3.8",
  p: "M.5 3.7Q1.4 8.6 .8 14C1 10 1 5.2 3.1 3.9C6.9 1.3 8.1 8.5 4.4 9.6Q2.6 10.3 1.1 8.9",
  q: "M5.6 4.1C2 1.8 -.8 6.3 .7 8.8S5.9 8 5.8 3.9Q5.3 9.4 6.4 13.9",
  r: "M.4 3.8Q1.1 5.2 .8 9.8C1.3 6 2.8 2.4 5 3.8",
  s: "M5 4.1C3.8 2.7 .9 3.2 .8 4.8S5.2 6.6 5 8.7Q4.6 11 .3 9.2",
  t: "M2.4 .9Q1.4 5.3 1.7 8.7Q2.1 11 4.6 9.1M.2 4.2L4.8 4",
  u: "M.7 3.7C.5 6.6 -.3 10.6 2.3 9.7S5.5 6.1 5.7 3.6Q5.2 9.2 6.5 9.8",
  v: "M.3 3.6Q1.2 7.8 2.7 9.9Q4.4 7.2 6.3 3.4",
  w: "M.3 3.5Q.7 7.5 2.1 9.9Q4 7.4 4.9 4.4Q5.2 7.3 6.9 9.6Q8.9 7.3 9.9 3.7",
  x: "M.2 3.7Q2.5 6.6 5.8 9.8M5.5 3.6Q3.3 6.1 .2 9.8",
  y: "M.3 3.6C.3 6 .7 10.6 3 9.5Q5.3 8 5.8 3.6C5.8 7.1 5.1 15.8 1.6 13.7",
  z: "M.5 4Q2.5 3.5 5.5 3.7L.7 9.7Q2.8 9.3 5.9 9.7",
};

const LOWERCASE = new Map(
  Object.entries(LOWERCASE_PATHS).map(([letter, path]) => {
    const strokes = pointsOnPath(path, 0.012);
    const advance = Math.max(...strokes.flat().map(([x]) => x)) + 1.4;
    return [letter, { advance, strokes }];
  }),
);

function letterWord(text: string, style: IHandStyle, seed: number): readonly Line[] {
  if (!/[a-z]/u.test(text)) return renderArchitecturalText(text, 0, -style.capHeight, Infinity, style, { seed }).lines;
  const rng = new SeededRng(seed);
  const lines: Line[] = [];
  let cursor = 0;
  for (const letter of text) {
    const glyph = LOWERCASE.get(letter);
    if (!glyph) {
      lines.push(
        ...renderArchitecturalText(letter, cursor, -style.capHeight, Infinity, style, { seed: rng.randint(1, 65535) })
          .lines,
      );
      cursor += (GLYPHS[letter.toUpperCase()]!.advance + style.tracking) * style.capHeight;
      continue;
    }
    const unit = (style.capHeight / 10) * rng.uniform(0.95, 1.05);
    const slant = Math.tan(((style.baseSlantDeg + rng.gauss(0, 3)) * Math.PI) / 180);
    const baseline = rng.gauss(0, style.capHeight * 0.032);
    for (const stroke of glyph.strokes) {
      const controls = stroke.map(([x, y]): Point2D => [
        cursor + (x + (10 - y) * slant) * unit,
        baseline + (y - 10) * unit,
      ]);
      const points = pointsToRm(catmullRomSample(controls, 2), rng, unit * 0.16, unit * 0.08, unit * 0.065);
      lines.push(createLine(style, points, style.thickness));
    }
    cursor += glyph.advance * unit;
  }
  return lines;
}

// Shape the complete word so accents, ligatures and joined letters stay together.
function outlineWord(text: string, font: FontKey, style: IHandStyle, seed: number): Line[] {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><text font-family="sans-serif" font-size="${font.size}" font-weight="${font.weight}">${Bun.escapeHTML(text)}</text></svg>`;
  const outline = new Resvg(svg, { font: { defaultFontFamily: FALLBACK_FONT, sansSerifFamily: FALLBACK_FONT } });
  const paths = new DOMParser().parseFromString(outline.toString(), "image/svg+xml").getElementsByTagName("path");
  const rng = new SeededRng(seed);
  const lines = Array.from(paths).flatMap((path) =>
    pointsOnPath(path.getAttribute("d") ?? "", 0.3).map((contour) =>
      createLine(style, pointsToRm(contour, rng, 0.12, 0.07, 0.05), style.thickness),
    ),
  );
  if (!lines.length) throw new Error(`no installed font could draw the Mermaid label “${text}”`);
  return lines;
}

function capBaseline(y: number, capHeight: number, baseline: string) {
  if (baseline === "middle" || baseline === "central") return y + capHeight / 2;
  if (baseline === "text-before-edge" || baseline === "hanging") return y + capHeight;
  return y;
}

function sketchWord(text: string, font: FontKey, style: IHandStyle, seed: number, x: number, y: number, width: number) {
  const hasGlyphs = Array.from(text).every((ch) => Object.hasOwn(GLYPHS, ch.toUpperCase()));
  const fontStrokes = hasGlyphs ? letterWord(text, style, seed) : outlineWord(text, font, style, seed);
  let left = Infinity;
  let right = -Infinity;
  for (const line of fontStrokes) {
    for (const point of line.points) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
    }
  }
  // Keep even narrow tick labels inside the advance used by Mermaid's layout.
  const scale = Math.min(1, width / Math.max(1, right - left));
  const origin = x + (width - scale * (right - left)) / 2;
  const penScale = font.weight >= 600 ? 3.35 : 2.55;
  return fontStrokes.map((line) => ({
    ...line,
    points: line.points.map((p) => ({
      ...p,
      x: origin + (p.x - left) * scale,
      y: y + p.y,
      width: Math.round(p.width * penScale),
    })),
  }));
}

export function sketchMermaidText(
  element: Element,
  fontSize: number,
  anchor: string,
  baseline: string,
  seed: number,
  color: PenColorName = "BLACK",
): Line[] {
  let x = Number(element.getAttribute("x")) + Number(element.getAttribute("dx"));
  let y = Number(element.getAttribute("y")) + Number(element.getAttribute("dy"));
  let chunkX = x;
  let chunkAnchor = anchor;
  let chunk: Line[] = [];
  const output: Line[] = [];
  function flush() {
    const factor = chunkAnchor === "middle" ? 0.5 : chunkAnchor === "end" ? 1 : 0;
    const offset = (x - chunkX) * factor;
    for (const line of chunk) output.push({ ...line, points: line.points.map((p) => ({ ...p, x: p.x - offset })) });
    chunk = [];
  }

  // Mermaid starts each wrapped line with an absolutely positioned tspan. Following
  // spans share its text anchor, including an emphasized word or a superscript.
  for (const node of element.childNodes) {
    const span = node.nodeType === 1 ? (node as Element) : undefined;
    if (span && span.tagName !== "tspan") continue;
    const text = span ? span.textContent : node.nodeValue;
    if (!text || (!span && node.nodeType !== 3 && node.nodeType !== 4)) continue;
    if (span?.hasAttribute("x") || span?.hasAttribute("y")) {
      flush();
      if (span.hasAttribute("x")) x = Number(span.getAttribute("x"));
      if (span.hasAttribute("y")) y = Number(span.getAttribute("y"));
      chunkX = x;
      chunkAnchor = span.getAttribute("text-anchor") ?? anchor;
    }
    x += Number(span?.getAttribute("dx") ?? 0);
    y += Number(span?.getAttribute("dy") ?? 0);
    const size = fontSizePx(span?.getAttribute("font-size"), fontSize) ?? fontSize;
    const weight = span?.getAttribute("font-weight") ?? element.getAttribute("font-weight");
    const font = {
      family: span?.getAttribute("font-family") ?? element.getAttribute("font-family") ?? "sans-serif",
      size,
      weight: weight === "bold" ? 700 : Number(weight) || 400,
    };
    const isItalic = (span?.getAttribute("font-style") ?? element.getAttribute("font-style")) === "italic";
    const style = createHandStyle({
      color,
      capHeight: size * 0.76,
      baseSlantDeg: isItalic ? 17 : 7,
    });
    const textY = capBaseline(y, style.capHeight, span?.getAttribute("dominant-baseline") ?? baseline);
    const startX = x;
    for (const token of text.match(/\s+|\S+/gu) ?? []) {
      const width = tableMeasurer.width(token, font, 0);
      if (width > 0 && token.trim()) chunk.push(...sketchWord(token, font, style, seed++, x, textY, width));
      x += width;
    }
    const decoration = span?.getAttribute("text-decoration") ?? element.getAttribute("text-decoration") ?? "";
    for (const mark of decoration.split(" ")) {
      if (mark !== "underline" && mark !== "line-through") continue;
      const markY = textY + (mark === "underline" ? 0.14 : -0.37) * size;
      const samples = catmullRomSample([
        [startX, markY],
        [x, markY],
      ]);
      chunk.push(createLine(style, pointsToRm(samples, new SeededRng(seed++), 0.25, 0.12, 0), style.thickness));
    }
  }
  flush();
  return output;
}
