import { Resvg } from "@resvg/resvg-js";
import type { Line, Point } from "rmscene-ts";
import { createHandStyle, createLine } from "./strokePhysics.ts";

const MARKER = createHandStyle({ tool: "MARKER_2" });
const WHITE = 0xffffff;
const SANS_FAMILY = process.platform === "linux" ? "DejaVu Sans" : "Arial";
const FONT = { defaultFontFamily: SANS_FAMILY, sansSerifFamily: SANS_FAMILY };

interface IMermaidInk {
  readonly lines: Line[];
  readonly height: number;
}

// Quantizing antialiased edges avoids a separate pen stroke for every shade of the same color.
const CHANNEL = Uint8Array.from({ length: 256 }, (_, n) => Math.round(n / 17) * 17);

function pixelColor(pixels: Uint8Array, offset: number): number {
  return (CHANNEL[pixels[offset]!]! << 16) | (CHANNEL[pixels[offset + 1]!]! << 8) | CHANNEL[pixels[offset + 2]!]!;
}

export function layoutMermaidInk(svg: string, left: number, top: number, width: number): IMermaidInk {
  const options = { background: "white", font: FONT };
  let renderer = new Resvg(svg, options);
  const drawWidth = Math.min(renderer.width * 1.6, width);
  const height = (renderer.height * drawWidth) / renderer.width;
  if (height > 1872) throw new Error("diagram exceeds the page height");
  // Sample at the physical page resolution so small labels get full-size glyph detail.
  const sampleWidth = Math.max(1, Math.round(drawWidth));
  if (sampleWidth !== renderer.width) {
    renderer = new Resvg(svg, { ...options, fitTo: { mode: "width", value: sampleWidth } });
  }
  const raster = renderer.render();
  const pixels = raster.pixels;
  const step = drawWidth / raster.width;
  // Round marker tips need a half-pixel of overlap to cover the corners between rows.
  // rmscene's marker uses 0.9 page units per ten point-width units.
  const pointWidth = Math.round((15 * step) / 0.9);
  const lines: Line[] = [];
  for (let row = 0; row < raster.height; row++) {
    const y = top + (row + 0.5) * (height / raster.height);
    const point = (column: number): Point => ({
      x: left + (column + 0.5) * step,
      y,
      width: pointWidth,
      pressure: 200,
      direction: 0,
      speed: 8,
    });
    let start = 0;
    while (start < raster.width) {
      const offset = (row * raster.width + start) * 4;
      const color = pixelColor(pixels, offset);
      let end = start + 1;
      while (end < raster.width && pixelColor(pixels, offset + (end - start) * 4) === color) end++;
      if (color !== WHITE) {
        const points = start === end - 1 ? [point(start)] : [point(start), point(end - 1)];
        lines.push({
          ...createLine(MARKER, points, step),
          colorRgba: [color >> 16, (color >> 8) & 255, color & 255, 255],
        });
      }
      start = end;
    }
  }
  if (!lines.length) throw new Error("diagram contains no visible ink");
  return { lines, height };
}
