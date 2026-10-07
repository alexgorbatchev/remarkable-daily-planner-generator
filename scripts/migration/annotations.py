"""Distinguish annotation content from native metadata without rewriting bytes."""

import io

from rmscene import read_blocks, scene_stream as ss


def has_annotations(data):
    """Unknown content remains protected; only recognized empty blocks are safe."""
    try:
        blocks = list(read_blocks(io.BytesIO(data)))
    except Exception as error:
        raise ValueError("Cannot inspect native annotation content") from error
    for block in blocks:
        # SceneInfo holds document visibility, paper size and viewport metadata.
        # Firmware extensions to that metadata do not contain scene items.
        if isinstance(block, ss.SceneInfo):
            continue
        if block.extra_data:
            return True
        if isinstance(block, (ss.AuthorIdsBlock, ss.MigrationInfoBlock, ss.SceneTreeBlock, ss.TreeNodeBlock, ss.SceneGroupItemBlock)):
            continue
        if isinstance(block, ss.PageInfoBlock) and block.text_chars_count == 0 and block.text_lines_count == 0:
            continue
        if isinstance(block, ss.SceneLineItemBlock) and block.item.value is None and block.item.deleted_length > 0 and not block.extra_value_data:
            continue
        return True
    return False
