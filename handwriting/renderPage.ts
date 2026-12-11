import type { Line } from "rmscene-ts";
import { GLYPHS } from "./constants.ts";
import { layoutMermaidInk } from "./layoutMermaidInk.ts";
import { layoutNotebookDiagram } from "./layoutNotebookDiagram.ts";
import { renderArchitecturalText } from "./renderArchitecturalText.ts";
import { renderMermaidSvg } from "./renderMermaidSvg.ts";
import { SeededRng } from "./SeededRng.ts";
import { serializeLayeredRm } from "./serializeLayeredRm.ts";
import { markCheckbox } from "./sketchPrimitives.ts";
import { createHandStyle } from "./strokePhysics.ts";
import type { IRenderPageOptions } from "./types.ts";

// Native scene coordinates on a 1404 × 1872 planner page. Leave the navigation header clear.
const LEFT = -616;
const RIGHT = 616;
const TOP = 212;
const BODY = createHandStyle({ capHeight: 22 });
const TITLE = createHandStyle({ capHeight: 31 });
const HEADING = createHandStyle({ capHeight: 25 });

export function renderPageLines(source: string, options: IRenderPageOptions = {}): Line[] {
  const lines: Line[] = [];
  const rng = new SeededRng(42);
  let y = TOP;

  function placeDiagram(ink: ReturnType<typeof layoutNotebookDiagram>, location = "") {
    if (y + ink.height > 1840) throw new Error(`${location}diagram exceeds the page height`);
    for (const line of ink.lines) lines.push(line);
    y += ink.height + BODY.capHeight;
  }

  if (options.format === "diagram") {
    placeDiagram(layoutNotebookDiagram(source, LEFT, y, RIGHT - LEFT));
    return lines;
  }
  const rows = source.split(/\r\n?|\n/);
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!.trim().replace(/\s+/gu, " ");
    if (!row) {
      if (lines.length) y += BODY.capHeight;
      continue;
    }

    const fence = /^(`{3,}|~{3,}) ?mermaid$/i.exec(row)?.[1];
    if (fence) {
      const openingLine = index + 1;
      const closing = new RegExp(`^${fence[0]}{${fence.length},}$`);
      index = openingLine;
      while (index < rows.length && !closing.test(rows[index]!.trim())) index++;
      if (index === rows.length) throw new Error(`Line ${openingLine}: unclosed Mermaid fence`);
      const diagram = rows.slice(openingLine, index).join("\n");
      if (!diagram.trim()) throw new Error(`Line ${openingLine}: empty Mermaid diagram`);

      let ink;
      try {
        ink = layoutMermaidInk(renderMermaidSvg(diagram), LEFT, y, RIGHT - LEFT);
      } catch (error) {
        throw new Error(`Line ${openingLine}: Mermaid: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
      placeDiagram(ink, `Line ${openingLine}: `);
      continue;
    }

    const embed = /^!\[(?:[^\]\\]|\\.)*\]\((?:<([^<>]+\.diagram\.json)>|([^\s<>]+\.diagram\.json))\)$/i.exec(
      rows[index]!.trim(),
    );
    if (embed) {
      const destination = embed[1] ?? embed[2]!;
      try {
        const path = decodeURIComponent(destination);
        if (/^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(path)) throw new Error("expected a relative diagram path");
        if (!options.loadDiagram) throw new Error("supply loadDiagram to resolve diagram links");
        placeDiagram(layoutNotebookDiagram(options.loadDiagram(path), LEFT, y, RIGHT - LEFT));
      } catch (error) {
        throw new Error(
          `Line ${index + 1}: ${destination}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      continue;
    }

    const prefix = /^(#{1,2} |[-*] (?:\[([ xX])\] )?)/.exec(row);
    const marker = prefix?.[0] ?? "";
    const task = prefix?.[2];
    const isHeading = marker.startsWith("#");
    const isList = Boolean(marker) && !isHeading;
    const style = isHeading ? (marker === "# " ? TITLE : HEADING) : BODY;
    const text = row.slice(marker.length).replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
    for (const ch of text) {
      if (ch !== " " && !Object.hasOwn(GLYPHS, ch.toUpperCase())) {
        throw new Error(`Line ${index + 1}: unsupported handwriting character ${ch}`);
      }
    }
    const x = isList ? LEFT + 40 : LEFT;
    const result = renderArchitecturalText(text, x, y, RIGHT - x, style, {
      seed: rng.randint(1, 99999),
      isAllCaps: isHeading,
    });
    if (task !== undefined) {
      lines.push(...markCheckbox(task === " " ? "outline" : "x", LEFT + 11, y + 13, BODY, rng, 10));
    } else if (isList) {
      lines.push(...renderArchitecturalText("•", LEFT, y, 40, BODY).lines);
    }
    for (const line of result.lines) {
      for (const point of line.points) {
        if (point.x > 700 || point.x < -700) throw new Error(`Line ${index + 1}: text exceeds the page width`);
        if (point.y > 1840) throw new Error(`Line ${index + 1}: text exceeds the page height`);
      }
      lines.push(line);
    }
    // endY is the next baseline. The next render call expects the top of the letters.
    y = result.endY - style.capHeight + (isHeading ? 12 : 5);
  }
  if (!lines.length) throw new Error("Page is empty");
  return lines;
}

export function renderPage(source: string, options?: IRenderPageOptions): Uint8Array {
  return serializeLayeredRm([{ name: "Planner", lines: renderPageLines(source, options) }]);
}
