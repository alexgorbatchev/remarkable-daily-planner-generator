import {
  BlockType,
  CrdtSequence,
  END_MARKER,
  crdtId,
  crdtIdKey,
  crdtIdsEqual,
  readBlocks,
  writeBlocks,
  type Block,
  type CrdtId,
  type Line,
} from "rmscene-ts";
import type { ILayerSpec, IMergeLayerOptions } from "./types.ts";

const EMPTY_BYTES = new Uint8Array(0);
const ROOT_ID = crdtId(0, 1);

interface ILayerMeta {
  readonly layerId: CrdtId;
  readonly labelTs: CrdtId;
  readonly itemId: CrdtId;
  readonly name: string;
  readonly lines: readonly Line[];
}

export function serializeLayeredRm(layers: readonly ILayerSpec[], authorUuid = crypto.randomUUID()): Uint8Array {
  const blocks: Block[] = [
    {
      kind: "authorIds",
      blockType: BlockType.AuthorIds,
      minVersion: 1,
      currentVersion: 1,
      extraData: EMPTY_BYTES,
      authorUuids: [{ authorId: 1, uuid: authorUuid }],
    },
    {
      kind: "migrationInfo",
      blockType: BlockType.MigrationInfo,
      minVersion: 1,
      currentVersion: 1,
      extraData: EMPTY_BYTES,
      migrationId: crdtId(1, 1),
      isDevice: true,
      unknown: false,
      unknownPresent: true,
    },
    {
      kind: "pageInfo",
      blockType: BlockType.PageInfo,
      minVersion: 0,
      currentVersion: 1,
      extraData: EMPTY_BYTES,
      loadsCount: 1,
      mergesCount: 0,
      textCharsCount: 0,
      textLinesCount: 0,
      typeFolioUseCount: 0,
    },
  ];

  let seq = 20;
  const meta: ILayerMeta[] = layers.map((layer, index) => {
    if (index === 0) {
      return { layerId: crdtId(0, 11), labelTs: crdtId(0, 12), itemId: crdtId(0, 13), ...layer };
    }
    const entry: ILayerMeta = {
      layerId: crdtId(1, seq),
      labelTs: crdtId(1, seq + 1),
      itemId: crdtId(1, seq + 2),
      ...layer,
    };
    seq += 10;
    return entry;
  });

  for (const m of meta) {
    blocks.push({
      kind: "sceneTree",
      blockType: BlockType.SceneTree,
      minVersion: 1,
      currentVersion: 1,
      extraData: EMPTY_BYTES,
      treeId: m.layerId,
      nodeId: END_MARKER,
      isUpdate: true,
      parentId: ROOT_ID,
    });
  }

  blocks.push({
    kind: "treeNode",
    blockType: BlockType.TreeNode,
    minVersion: 1,
    currentVersion: 2,
    extraData: EMPTY_BYTES,
    group: {
      kind: "group",
      nodeId: ROOT_ID,
      children: new CrdtSequence(),
      label: { timestamp: END_MARKER, value: "" },
      visible: { timestamp: END_MARKER, value: true },
    },
  });

  for (const m of meta) {
    blocks.push({
      kind: "treeNode",
      blockType: BlockType.TreeNode,
      minVersion: 1,
      currentVersion: 2,
      extraData: EMPTY_BYTES,
      group: {
        kind: "group",
        nodeId: m.layerId,
        children: new CrdtSequence(),
        label: { timestamp: m.labelTs, value: m.name },
        visible: { timestamp: END_MARKER, value: true },
      },
    });
  }

  let prevGroup = END_MARKER;
  for (const m of meta) {
    blocks.push({
      kind: "sceneGroupItem",
      blockType: BlockType.SceneGroupItem,
      minVersion: 1,
      currentVersion: 1,
      extraData: EMPTY_BYTES,
      extraValueData: EMPTY_BYTES,
      parentId: ROOT_ID,
      item: {
        itemId: m.itemId,
        leftId: prevGroup,
        rightId: END_MARKER,
        deletedLength: 0,
        value: m.layerId,
        valuePresent: true,
        extraData: EMPTY_BYTES,
      },
    });
    prevGroup = m.itemId;
  }

  for (const m of meta) {
    let prevLine = END_MARKER;
    for (const line of m.lines) {
      const lineId = crdtId(1, seq++);
      blocks.push({
        kind: "sceneLineItem",
        blockType: BlockType.SceneLineItem,
        minVersion: 2,
        currentVersion: 2,
        extraData: EMPTY_BYTES,
        extraValueData: EMPTY_BYTES,
        parentId: m.layerId,
        item: {
          itemId: lineId,
          leftId: prevLine,
          rightId: END_MARKER,
          deletedLength: 0,
          value: line,
          valuePresent: true,
          extraData: EMPTY_BYTES,
        },
      });
      prevLine = lineId;
    }
  }

  return writeBlocks(blocks, { version: "3.2" });
}

export function mergeLayerIntoRm(existingBytes: Uint8Array, options: IMergeLayerOptions): Uint8Array {
  const { layerName, lines, authorUuid = crypto.randomUUID() } = options;
  const parsed = readBlocks(existingBytes);

  const replacedLayerKeys = new Set<string>();
  for (const block of parsed) {
    if (block.kind === "treeNode" && block.group.label.value === layerName) {
      replacedLayerKeys.add(crdtIdKey(block.group.nodeId));
    }
  }

  const kept: Block[] = [];
  for (const block of parsed) {
    if (block.kind === "sceneTree" && replacedLayerKeys.has(crdtIdKey(block.treeId))) continue;
    if (block.kind === "treeNode" && replacedLayerKeys.has(crdtIdKey(block.group.nodeId))) continue;
    if (block.kind === "sceneGroupItem" && block.item.value && replacedLayerKeys.has(crdtIdKey(block.item.value))) {
      continue;
    }
    if (block.kind === "sceneLineItem" && replacedLayerKeys.has(crdtIdKey(block.parentId))) continue;
    kept.push(block);
  }

  let authorId = 2;
  let lastRootItem = END_MARKER;
  let maxSeq = 20n;

  const updatedBlocks: Block[] = kept.map((block) => {
    if (block.kind === "authorIds") {
      const highestAuthor = block.authorUuids.reduce((acc, entry) => Math.max(acc, entry.authorId), 0);
      authorId = Math.max(2, highestAuthor + 1);
      return {
        ...block,
        authorUuids: [...block.authorUuids, { authorId, uuid: authorUuid }],
      };
    }
    if (block.kind === "sceneGroupItem" && crdtIdsEqual(block.parentId, ROOT_ID)) {
      lastRootItem = block.item.itemId;
      if (block.item.itemId.part2 > maxSeq) maxSeq = block.item.itemId.part2;
    } else if (block.kind === "sceneLineItem") {
      if (block.item.itemId.part2 > maxSeq) maxSeq = block.item.itemId.part2;
    } else if (block.kind === "treeNode") {
      if (block.group.nodeId.part2 > maxSeq) maxSeq = block.group.nodeId.part2;
      if (block.group.label.timestamp.part2 > maxSeq) maxSeq = block.group.label.timestamp.part2;
    }
    return block;
  });

  const baseSeq = maxSeq + 10n;
  const layerId = crdtId(authorId, baseSeq);
  const labelTs = crdtId(authorId, baseSeq + 1n);
  const groupItemId = crdtId(authorId, baseSeq + 2n);

  const treeBlock: Block = {
    kind: "sceneTree",
    blockType: BlockType.SceneTree,
    minVersion: 1,
    currentVersion: 1,
    extraData: EMPTY_BYTES,
    treeId: layerId,
    nodeId: END_MARKER,
    isUpdate: true,
    parentId: ROOT_ID,
  };
  const nodeBlock: Block = {
    kind: "treeNode",
    blockType: BlockType.TreeNode,
    minVersion: 1,
    currentVersion: 2,
    extraData: EMPTY_BYTES,
    group: {
      kind: "group",
      nodeId: layerId,
      children: new CrdtSequence(),
      label: { timestamp: labelTs, value: layerName },
      visible: { timestamp: END_MARKER, value: true },
    },
  };
  const groupBlock: Block = {
    kind: "sceneGroupItem",
    blockType: BlockType.SceneGroupItem,
    minVersion: 1,
    currentVersion: 1,
    extraData: EMPTY_BYTES,
    extraValueData: EMPTY_BYTES,
    parentId: ROOT_ID,
    item: {
      itemId: groupItemId,
      leftId: lastRootItem,
      rightId: END_MARKER,
      deletedLength: 0,
      value: layerId,
      valuePresent: true,
      extraData: EMPTY_BYTES,
    },
  };

  const out: Block[] = [];
  let hasInsertedTree = false;
  let hasInsertedNode = false;
  let hasInsertedGroup = false;

  for (let i = 0; i < updatedBlocks.length; i++) {
    const block = updatedBlocks[i];
    if (!block) continue;
    const next = updatedBlocks[i + 1];
    out.push(block);
    if (block.kind === "sceneTree" && next?.kind !== "sceneTree" && !hasInsertedTree) {
      out.push(treeBlock);
      hasInsertedTree = true;
    }
    if (block.kind === "treeNode" && next?.kind !== "treeNode" && !hasInsertedNode) {
      out.push(nodeBlock);
      hasInsertedNode = true;
    }
    if (block.kind === "sceneGroupItem" && next?.kind !== "sceneGroupItem" && !hasInsertedGroup) {
      out.push(groupBlock);
      hasInsertedGroup = true;
    }
  }

  if (!hasInsertedTree) out.push(treeBlock);
  if (!hasInsertedNode) out.push(nodeBlock);
  if (!hasInsertedGroup) out.push(groupBlock);

  let prevLine = END_MARKER;
  let lineSeq = baseSeq + 10n;
  for (const line of lines) {
    const lineId = crdtId(authorId, lineSeq);
    lineSeq += 1n;
    out.push({
      kind: "sceneLineItem",
      blockType: BlockType.SceneLineItem,
      minVersion: 2,
      currentVersion: 2,
      extraData: EMPTY_BYTES,
      extraValueData: EMPTY_BYTES,
      parentId: layerId,
      item: {
        itemId: lineId,
        leftId: prevLine,
        rightId: END_MARKER,
        deletedLength: 0,
        value: line,
        valuePresent: true,
        extraData: EMPTY_BYTES,
      },
    });
    prevLine = lineId;
  }

  return writeBlocks(out, { version: "3.2" });
}
