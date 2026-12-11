import { fontSizePx, tableMeasurer, type FontKey } from "@mermaid-js/core/text";
import { Resvg } from "@resvg/resvg-js";
import { DOMParser, type Element } from "@xmldom/xmldom";
import { pointsOnPath } from "points-on-path";
import type { Line, PenColorName } from "rmscene-ts";
import { GLYPHS } from "./constants.ts";
import { renderArchitecturalText } from "./renderArchitecturalText.ts";
import { SeededRng } from "./SeededRng.ts";
import { catmullRomSample, createHandStyle, createLine, pointsToRm } from "./strokePhysics.ts";
import type { IHandStyle } from "./types.ts";

const FALLBACK_FONT = process.platform === "linux" ? "DejaVu Sans" : "Arial";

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

function hasNoteGlyphs(text: string) {
  return Array.from(text).every((ch) => ch === " " || Object.hasOwn(GLYPHS, ch.toUpperCase()));
}

function sketchRun(text: string, font: FontKey, style: IHandStyle, seed: number, x: number, y: number, width: number) {
  const fontStrokes = hasNoteGlyphs(text)
    ? renderArchitecturalText(text, 0, -style.capHeight, Infinity, style, { seed }).lines
    : outlineWord(text, font, style, seed);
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
  const penScale = font.weight >= 600 ? 1.35 : 1;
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
      ...(isItalic && { baseSlantDeg: 17 }),
    });
    const textY = capBaseline(y, style.capHeight, span?.getAttribute("dominant-baseline") ?? baseline);
    const startX = x;
    // A complete label keeps the word spacing and baseline drift of a line of notes.
    // Preserve explicit span-edge spaces and shape unsupported words separately.
    const runs = text === text.trim() && hasNoteGlyphs(text) ? [text] : (text.match(/\s+|\S+/gu) ?? []);
    for (const token of runs) {
      const width = tableMeasurer.width(token, font, 0);
      if (width > 0 && token.trim()) chunk.push(...sketchRun(token, font, style, seed++, x, textY, width));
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
