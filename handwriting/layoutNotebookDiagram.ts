import { tableMeasurer } from "@mermaid-js/core/text";
import { layoutMermaidInk } from "./layoutMermaidInk.ts";
import { notebookArrowSvg } from "./notebookArrow.ts";
import {
  parseNotebookDiagram,
  type INotebookNode,
  type INotebookZone,
  type NotebookDiagramSource,
} from "./parseNotebookDiagram.ts";

interface ITextRow {
  text: string;
  size: number;
}

function textWidth(text: string, size: number): number {
  return tableMeasurer.width(text, { family: "sans-serif", size, weight: 400 }, 0);
}

function label(text: string, x: number, centerY: number, size: number, anchor = "start"): string {
  return `<text x="${x}" y="${centerY}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="middle">${Bun.escapeHTML(text)}</text>`;
}

function zoneFrame(zone: INotebookZone): string {
  const { x, y, width, height } = zone;
  const labelX = x + 18;
  const gapEnd = labelX + textWidth(zone.label, 14) + 7;
  if (gapEnd > x + width - 8 || (zone.detail && textWidth(zone.detail, 13) > width - 28))
    throw new Error(`zone "${zone.label}" needs more width for its text`);
  if (zone.detail && height < 30) throw new Error(`zone "${zone.label}" needs more height for its detail`);
  // Lift the pen on either side of the caption. The opening remains if the user moves the text later.
  const path = `M${labelX - 7},${y} H${x} V${y + height} H${x + width} V${y} H${gapEnd}`;
  return [
    `<path d="${path}" stroke="black" fill="none"/>`,
    label(zone.label, labelX, y, 14),
    zone.detail ? label(zone.detail, x + 14, y + 18, 13) : "",
  ].join("");
}

function nodeRows(node: INotebookNode): string {
  const isDecision = node.kind === "decision";
  const inset = node.doubleOutline ? 9 : 0;
  const width = node.width - 2 * inset;
  const height = node.height - 2 * inset;
  const rows: ITextRow[] = [];
  function wrap(text: string, size: number) {
    // The widest possible line in a diamond straddles its horizontal middle.
    const wrapWidth = isDecision && height > 0 ? width * (1 - size / height) - 10 : width - 16;
    let row = "";
    for (const word of text.split(/\s+/u)) {
      if (textWidth(word, size) > wrapWidth) throw new Error(`node "${node.id}" needs more width for "${word}"`);
      const next = row ? `${row} ${word}` : word;
      if (row && textWidth(next, size) > wrapWidth) {
        rows.push({ text: row, size });
        row = word;
      } else row = next;
    }
    rows.push({ text: row, size });
  }
  if (node.tag) wrap(node.tag, 11);
  wrap(node.name, 17);
  for (const line of node.lines) wrap(line, 13);
  const gap = 4;
  const textHeight = rows.reduce((sum, row) => sum + row.size, 0) + gap * (rows.length - 1);
  if (textHeight > height - 12) throw new Error(`node "${node.id}" needs more height for its text`);
  const centerX = node.x + node.width / 2;
  let rowTop = (node.height - textHeight) / 2;
  return rows
    .map(({ text, size }) => {
      if (isDecision) {
        const distance = Math.max(Math.abs(rowTop - node.height / 2), Math.abs(rowTop + size - node.height / 2));
        const span = width * (1 - (2 * distance) / height) - 10;
        if (textWidth(text, size) > span)
          throw new Error(`decision "${node.id}" needs more width or height for "${text}"`);
      }
      const ink = label(text, centerX, node.y + rowTop + size / 2, size, "middle");
      rowTop += size + gap;
      return ink;
    })
    .join("");
}

function nodeCard(node: INotebookNode): string {
  const { x, y, width, height } = node;
  const cx = x + width / 2,
    cy = y + height / 2;
  const outline =
    node.kind === "decision"
      ? `polygon points="${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}"`
      : `rect x="${x}" y="${y}" width="${width}" height="${height}"`;
  const dash = node.dashed ? ' stroke-dasharray="8 5"' : "";
  const classes = node.doubleOutline ? "node double-outline" : "node";
  return `<g class="${classes}"><${outline} fill="white" stroke="black"${dash}/></g>${nodeRows(node)}`;
}

export function layoutNotebookDiagram(
  source: string | NotebookDiagramSource,
  left: number,
  top: number,
  width: number,
): ReturnType<typeof layoutMermaidInk> {
  const scene = parseNotebookDiagram(source);
  const nodes = new Map(scene.nodes.map((node) => [node.id, node]));
  const arrows = scene.arrows.map((arrow) => notebookArrowSvg(arrow, nodes, scene.arrows));
  const parts = [
    ...scene.zones.map(zoneFrame),
    ...arrows.map((arrow) => arrow.shaft),
    ...scene.nodes.map(nodeCard),
    ...arrows.map((arrow) => arrow.label),
  ];
  for (const heading of scene.headings) {
    parts.push(label(heading.text, heading.x, heading.y + 9.5, 19));
    if (heading.detail) parts.push(label(heading.detail, heading.x, heading.y + 30.5, 13));
  }
  // The shared pen renderer attaches freehand arrowheads to the actual inked node contours.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" aria-roledescription="flowchart">${parts.join("")}</svg>`;
  return layoutMermaidInk(svg, left, top, width);
}
