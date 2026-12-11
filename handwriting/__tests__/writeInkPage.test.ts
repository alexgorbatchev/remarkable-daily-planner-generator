import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { readBlocks } from "rmscene-ts";

test("the ink-page recipe creates native ink and preserves an existing output", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ink-page-"));
  try {
    const source = join(directory, "daily notes.md");
    const output = join(directory, "daily notes.rm");
    const command = ["just", "ink-page", source, output];
    await Bun.write(source, "# Today\n- Review notes");
    const first = Bun.spawnSync(command);
    expect(first.stderr.toString()).toBe("");
    expect(first.exitCode).toBe(0);
    const original = await Bun.file(output).bytes();
    expect(readBlocks(original).some((block) => block.kind === "sceneLineItem")).toBe(true);

    await Bun.write(source, "A different page");
    expect(Bun.spawnSync(command).exitCode).toBe(1);
    expect(await Bun.file(output).bytes()).toEqual(original);
    expect(new Set(await readdir(directory))).toEqual(new Set(["daily notes.md", "daily notes.rm"]));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
