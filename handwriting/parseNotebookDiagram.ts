import { tableMeasurer } from "@mermaid-js/core/text";
import { z } from "zod";
import { sampleNotebookPath } from "./notebookArrow.ts";

const COORDINATE = z.number().nonnegative();
const LENGTH = z.number().positive();
const POSITION = { x: COORDINATE, y: COORDINATE };
const POINT = z.tuple([COORDINATE, COORDINATE]);
const TEXT = z
  .string()
  .trim()
  .min(1)
  .regex(/^[^\p{Cc}]+$/u, "use a single line of text");

const NODE = z
  .strictObject({
    ...POSITION,
    id: TEXT.optional(),
    name: TEXT.optional(),
    kind: z.enum(["card", "decision"]).default("card"),
    width: LENGTH.default(160),
    height: LENGTH.optional(),
    tag: TEXT.optional(),
    lines: z.array(TEXT).default([]),
    dashed: z.boolean().default(false),
    doubleOutline: z.boolean().optional(),
  })
  .transform((node, ctx) => {
    const id = node.id ?? node.name;
    if (!id) {
      ctx.addIssue({ code: "custom", message: "a node needs an id or name" });
      return z.NEVER;
    }
    return {
      ...node,
      id,
      name: node.name ?? id,
      height:
        node.height ?? (node.kind === "decision" ? 96 : 64) + 16 * (node.lines.length + Number(Boolean(node.tag))),
    };
  });

const ZONE = z.strictObject({ ...POSITION, width: LENGTH, height: LENGTH, label: TEXT, detail: TEXT.optional() });
const HEADING = z.strictObject({ ...POSITION, text: TEXT, detail: TEXT.optional() });
const ARROW = z.strictObject({
  from: TEXT,
  to: TEXT,
  path: TEXT.optional(),
  via: z.array(POINT).default([]),
  label: TEXT.optional(),
  labelAt: POINT.optional(),
  labelAlign: z.enum(["start", "middle", "end"]).default("middle"),
  dashed: z.boolean().default(false),
  twoWay: z.boolean().default(false),
});
const DIAGRAM = z.strictObject({
  width: LENGTH.optional(),
  height: LENGTH.optional(),
  nodes: z.array(NODE).default([]),
  zones: z.array(ZONE).default([]),
  headings: z.array(HEADING).default([]),
  arrows: z.array(ARROW).default([]),
});

export type INotebookNode = z.output<typeof NODE>;
export type INotebookZone = z.output<typeof ZONE>;
export type INotebookArrow = z.output<typeof ARROW>;
export type NotebookDiagramSource = z.input<typeof DIAGRAM>;
export interface INotebookDiagram extends z.output<typeof DIAGRAM> {
  width: number;
  height: number;
}

export function parseNotebookDiagram(source: string | NotebookDiagramSource): INotebookDiagram {
  let raw: unknown = source;
  if (typeof source === "string") {
    try {
      raw = JSON.parse(source);
    } catch (error) {
      throw new Error("invalid diagram JSON: " + (error instanceof Error ? error.message : String(error)), {
        cause: error,
      });
    }
  }
  const result = DIAGRAM.safeParse(raw);
  if (!result.success) throw new Error(z.prettifyError(result.error));
  const diagram = result.data;
  if (!(diagram.nodes.length || diagram.zones.length || diagram.headings.length)) throw new Error("empty diagram");

  const ids = new Set<string>();
  for (const node of diagram.nodes) {
    if (ids.has(node.id)) throw new Error(`duplicate node id "${node.id}"`);
    ids.add(node.id);
  }
  let right = 0,
    bottom = 0;
  function include(x: number, y: number) {
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  for (const box of [...diagram.zones, ...diagram.nodes]) include(box.x + box.width, box.y + box.height);
  for (const { x, y, text, detail } of diagram.headings) {
    include(x + tableMeasurer.width(text, { family: "sans-serif", size: 19, weight: 400 }, 0), y + 19);
    if (detail) include(x + tableMeasurer.width(detail, { family: "sans-serif", size: 13, weight: 400 }, 0), y + 37);
  }
  for (const arrow of diagram.arrows) {
    for (const id of [arrow.from, arrow.to]) {
      if (!ids.has(id)) throw new Error(`arrow references unknown node "${id}"`);
    }
    if (arrow.path && arrow.via.length) throw new Error("choose either path or via for an arrow");
    if (!arrow.path && arrow.from === arrow.to && arrow.via.length < 2)
      throw new Error("a loop needs at least two waypoints in via");
    if (arrow.path) {
      for (const [x, y] of sampleNotebookPath(arrow.path)) include(x, y);
    }
    for (const point of arrow.via) include(...point);
    if (arrow.labelAt) include(...arrow.labelAt);
  }
  if (diagram.width !== undefined && diagram.width < right) throw new Error("diagram content exceeds the canvas width");
  if (diagram.height !== undefined && diagram.height < bottom)
    throw new Error("diagram content exceeds the canvas height");
  return { ...diagram, width: diagram.width ?? right + 12, height: diagram.height ?? bottom + 12 };
}
