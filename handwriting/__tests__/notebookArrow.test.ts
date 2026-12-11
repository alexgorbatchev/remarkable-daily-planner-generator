import { DOMParser } from "@xmldom/xmldom";
import { expect, test } from "bun:test";
import { pointsOnPath } from "points-on-path";
import { notebookArrowSvg, sampleNotebookPath } from "../notebookArrow.ts";
import { parseNotebookDiagram } from "../parseNotebookDiagram.ts";

function draw(nodes: object[], arrow: object, siblings: object[] = []) {
  const diagram = parseNotebookDiagram(JSON.stringify({ nodes, arrows: [arrow, ...siblings] }));
  const { shaft, label } = notebookArrowSvg(
    diagram.arrows[0]!,
    new Map(diagram.nodes.map((n) => [n.id, n])),
    diagram.arrows,
  );
  const doc = new DOMParser().parseFromString(`<svg>${shaft}${label}</svg>`, "image/svg+xml");
  const paths = Array.from(doc.getElementsByTagName("path"));
  return {
    paths,
    contours: paths.map((p) => pointsOnPath(p.getAttribute("d")!, 0.1)[0]!),
    label: doc.getElementsByTagName("text")[0],
  };
}

const LEFT = { name: "A", x: 10, y: 20, width: 60, height: 40 };
const RIGHT = { ...LEFT, name: "B", x: 210 };

test("attaches a head to each facing border and labels a dashed horizontal arrow above the shaft", () => {
  const { paths, contours, label } = draw([LEFT, RIGHT], {
    from: "A",
    to: "B",
    twoWay: true,
    dashed: true,
    label: "A & <B>",
  });
  expect(paths[0]!.getAttribute("stroke-dasharray")).toBeTruthy();
  expect(contours).toHaveLength(3);
  expect(new Set(contours.slice(1).map((points) => points[0]![0]))).toEqual(new Set([70, 210]));
  for (const tip of contours.slice(1)) expect(tip[0]![1]).toBe(40);
  expect(label?.textContent).toBe("A & <B>");
  expect(Number(label?.getAttribute("x"))).toBeCloseTo(140, 0);
  // Leave room for both the handwritten baseline and the bow in the pen stroke.
  expect(40 - Number(label?.getAttribute("y"))).toBeGreaterThanOrEqual(8);
});

test("sweeps from the middle of a diamond side into an offset card", () => {
  const { contours } = draw(
    [
      { ...LEFT, kind: "decision" },
      { ...RIGHT, y: 150 },
    ],
    { from: "A", to: "B" },
  );
  const shaft = contours[0]!;
  expect(shaft[0]![0]).toBeCloseTo(55, 0);
  expect(shaft[0]![1]).toBeCloseTo(50, 0);
  expect(shaft.length).toBeGreaterThan(3);
  const tip = contours[1]![0]!;
  expect(tip[0] === 210 || tip[1] === 150).toBe(true);
});

test.each([true, false])("a centered decision branch sweeps away from its sibling, vertical=%s", (vertical) => {
  const gate = { ...LEFT, kind: "decision", x: 140, y: 150 };
  const aligned = { ...gate, name: "B", kind: "card", x: vertical ? 140 : 310, y: vertical ? 320 : 150 };
  const sibling = { ...aligned, name: "C", x: vertical ? 20 : 310, y: vertical ? 320 : 30 };
  const arrow = { from: "A", to: "B" };
  const [straight] = draw([gate, aligned, sibling], arrow).contours;
  const [sweep] = draw([gate, aligned, sibling], arrow, [{ from: "A", to: "C" }]).contours;
  expect(straight!.length).toBe(2);
  expect(sweep!.length).toBeGreaterThan(4);
  expect(sweep![0]).toEqual([185, 180]);
  expect(Math.max(...sweep!.map((p) => p[vertical ? 0 : 1]))).toBeGreaterThan(sweep![0]![vertical ? 0 : 1]);
});

test("rounds a return route and honors the supplied label position and anchor", () => {
  const { contours, label } = draw([LEFT], {
    from: "A",
    to: "A",
    via: [
      [125, 40],
      [125, 120],
      [40, 120],
    ],
    label: "try again",
    labelAt: [138, 85],
    labelAlign: "end",
  });
  expect(contours[0]!.some(([x, y]) => x > 110 && x < 125 && y > 40 && y < 55)).toBe(true);
  expect(contours[0]![0]).toEqual([70, 40]);
  expect(contours[1]![0]).toEqual([40, 60]);
  expect(label?.getAttribute("x")).toBe("138");
  expect(label?.getAttribute("y")).toBe("85");
  expect(label?.getAttribute("text-anchor")).toBe("end");
});

test("places labels outside neighboring vertical lanes", () => {
  const nodes = [LEFT, RIGHT, { ...LEFT, name: "C", y: 180 }, { ...RIGHT, name: "D", y: 180 }];
  const first = draw(nodes, { from: "A", to: "C", label: "left" }).label!;
  const second = draw(nodes, { from: "B", to: "D", label: "right" }).label!;
  expect(first.getAttribute("text-anchor")).toBe("end");
  expect(Number(first.getAttribute("x"))).toBeLessThan(40);
  expect(second.getAttribute("text-anchor")).toBe("start");
  expect(Number(second.getAttribute("x"))).toBeGreaterThan(240);
});

test("retains hand-placed contact points and curved routing in SVG path data", () => {
  const path = "M70,29 H145 Q155,29 155,39 V42 Q155,51 165,51 H210";
  const { contours } = draw([LEFT, RIGHT], { from: "A", to: "B", path, twoWay: true });
  expect(contours.slice(1).map((points) => points[0])).toEqual([
    [210, 51],
    [70, 29],
  ]);
  const shaft = contours[0]!;
  expect(shaft.some(([x, y]) => x > 146 && x < 155 && y > 29 && y < 39)).toBe(true);
  expect(shaft.at(-1)).toEqual([203, 51]);
});

test.each(["M0,0 Z", "H20", "M0,0 H", "M0,0 M1,1 H2", "M0 0 L0 0", "M0 0 H1e999", 'M 0 0 " H8'])(
  "rejects invalid connector path %s",
  (path) => {
    expect(() => sampleNotebookPath(path)).toThrow("path");
  },
);

test.each(["M70,29 Q140,29 140,40 T210,51", "M70,29 H170 Q180,29 180,39 V41 Q180,51 190,51 H202 H210"])(
  "keeps a full-size attached head even when the last curve sample or straight segment is short in %s",
  (path) => {
    const { contours } = draw([LEFT, RIGHT], { from: "A", to: "B", path });
    const [tip, left, right] = contours[1]!;
    const base = [(left![0] + right![0]) / 2, (left![1] + right![1]) / 2];
    expect(Math.hypot(tip![0] - base[0]!, tip![1] - base[1]!)).toBeCloseTo(7, 1);
    expect(contours[0]!.at(-1)![0]).toBeCloseTo(base[0]!, 1);
    expect(contours[0]!.at(-1)![1]).toBeCloseTo(base[1]!, 1);
  },
);
