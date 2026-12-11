import { describe, expect, test } from "bun:test";
import { parseNotebookDiagram } from "../parseNotebookDiagram.ts";

describe("positioned diagram source", () => {
  const node = { name: "Desk", x: 10, y: 20 };

  test("derives canvas and card dimensions from the content and uses names as IDs", () => {
    const result = parseNotebookDiagram(
      JSON.stringify({ nodes: [node, { id: "Shelf", x: 410, y: 80 }], arrows: [{ from: "Desk", to: "Shelf" }] }),
    );
    expect(result.nodes[0]).toMatchObject({ id: "Desk", kind: "card", dashed: false, lines: [] });
    expect(result.nodes[1]?.name).toBe("Shelf");
    expect(result.width).toBeGreaterThan(410 + result.nodes[1]!.width);
    expect(result.height).toBeGreaterThan(80 + result.nodes[1]!.height);
    expect(result.arrows[0]).toMatchObject({ via: [], twoWay: false, dashed: false });
  });

  test("includes zones, headings, and explicit arrow coordinates when sizing a canvas", () => {
    const diagram = {
      nodes: [node],
      zones: [{ x: 2, y: 8, width: 120, height: 64, label: "Room" }],
      headings: [{ x: 200, y: 200, text: "Hall", detail: "Upper floor" }],
      arrows: [
        {
          from: "Desk",
          to: "Desk",
          via: [
            [210, 12],
            [210, 66],
          ],
          label: "Return",
          labelAt: [320, 300],
          labelAlign: "start",
        },
      ],
    };
    const result = parseNotebookDiagram(JSON.stringify(diagram));
    expect(result.width).toBeGreaterThan(320);
    expect(result.height).toBeGreaterThan(300);
    expect(parseNotebookDiagram(JSON.stringify({ ...diagram, width: 500, height: 400 }))).toMatchObject({
      width: 500,
      height: 400,
    });
  });

  test("includes authored routes that leave and return to the node area", () => {
    const diagram = parseNotebookDiagram({
      nodes: [node],
      arrows: [{ from: "Desk", to: "Desk", path: "M 170,52 H 400 V 160 H 80 V 84" }],
    });
    expect(diagram.width).toBeGreaterThan(400);
    expect(diagram.height).toBeGreaterThan(160);
  });

  test.each([
    ["{", "JSON"],
    ["{}", "empty"],
    [JSON.stringify({ nodes: [node, node] }), "duplicate"],
    [JSON.stringify({ nodes: [{ x: 0, y: 0 }] }), "id or name"],
    [JSON.stringify({ nodes: [node], arrows: [{ from: "Desk", to: "other" }] }), "other"],
    [JSON.stringify({ nodes: [node], arrows: [{ from: "unlisted", to: "Desk" }] }), "unlisted"],
    [JSON.stringify({ nodes: [node], arrows: [{ from: "Desk", to: "Desk" }] }), "waypoints"],
    [
      JSON.stringify({ nodes: [node], arrows: [{ from: "Desk", to: "Desk", via: [[9, 20]], path: "M10 20H100" }] }),
      "path or via",
    ],
    [JSON.stringify({ nodes: [{ ...node, width: 0 }] }), "nodes[0].width"],
    [JSON.stringify({ nodes: [{ ...node, typo: 10 }] }), "typo"],
    [JSON.stringify({ width: 5, nodes: [node] }), "width"],
    [JSON.stringify({ height: 5, nodes: [node] }), "height"],
  ])("rejects invalid diagram %s", (source, message) => {
    expect(() => parseNotebookDiagram(source)).toThrow(message);
  });
});
