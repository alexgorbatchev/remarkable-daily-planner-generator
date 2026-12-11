import assert from "node:assert";
import { describe, expect, test } from "bun:test";
import { readBlocks } from "rmscene-ts";
import { renderArchitecturalText } from "../renderArchitecturalText.ts";
import { mergeLayerIntoRm, serializeLayeredRm } from "../serializeLayeredRm.ts";
import { createHandStyle } from "../strokePhysics.ts";

describe("serializeLayeredRm and mergeLayerIntoRm", () => {
  test("serializes multi-layer v6 .rm bytes that round-trip cleanly", () => {
    const style = createHandStyle({ capHeight: 24 });
    const layer1Lines = renderArchitecturalText("HI", 0, 100, 400, style, { seed: 1 }).lines;
    const layer2Lines = renderArchitecturalText("OK", 0, 200, 400, style, { seed: 2 }).lines;

    const bytes = serializeLayeredRm([
      { name: "Layer 1", lines: layer1Lines },
      { name: "Agent", lines: layer2Lines },
    ]);

    const blocks = readBlocks(bytes);
    const layerNames = blocks
      .filter((block) => block.kind === "treeNode" && block.group.label.value.length > 0)
      .map((block) => {
        assert(block.kind === "treeNode");
        return block.group.label.value;
      });
    const lineCount = blocks.filter((block) => block.kind === "sceneLineItem").length;

    expect(layerNames).toEqual(["Layer 1", "Agent"]);
    expect(lineCount).toBe(layer1Lines.length + layer2Lines.length);
  });

  test("merges a dedicated layer onto existing ink and replaces it cleanly on re-merge", () => {
    const black = createHandStyle({ capHeight: 24, color: "BLACK" });
    const blue = createHandStyle({ capHeight: 24, color: "BLUE" });

    const userLines = renderArchitecturalText("USER", 0, 100, 400, black, { seed: 10 }).lines;
    const calV1 = renderArchitecturalText("V1", 0, 220, 400, blue, { seed: 11 }).lines;
    const calV2 = renderArchitecturalText("V22", 0, 220, 400, blue, { seed: 12 }).lines;

    const baseRm = serializeLayeredRm([{ name: "Layer 1", lines: userLines }]);
    const mergedV1 = mergeLayerIntoRm(baseRm, { layerName: "Calendar", lines: calV1 });
    const mergedV2 = mergeLayerIntoRm(mergedV1, { layerName: "Calendar", lines: calV2 });

    const blocksV2 = readBlocks(mergedV2);
    const layerNames = blocksV2
      .filter((block) => block.kind === "treeNode" && block.group.label.value.length > 0)
      .map((block) => {
        assert(block.kind === "treeNode");
        return block.group.label.value;
      });
    const authorBlock = blocksV2.find((block) => block.kind === "authorIds");
    assert(authorBlock !== undefined && authorBlock.kind === "authorIds");

    const groupItems = blocksV2.filter((block) => block.kind === "sceneGroupItem");
    const calendarGroup = groupItems[1];
    assert(calendarGroup !== undefined && calendarGroup.kind === "sceneGroupItem");

    const lineBlocks = blocksV2.filter((block) => block.kind === "sceneLineItem");

    expect(layerNames).toEqual(["Layer 1", "Calendar"]);
    expect(authorBlock.authorUuids.length).toBe(3);
    expect(calendarGroup.item.itemId.part2).toBeGreaterThan(calendarGroup.item.leftId.part2);
    expect(lineBlocks.length).toBe(userLines.length + calV2.length);
  });
});
