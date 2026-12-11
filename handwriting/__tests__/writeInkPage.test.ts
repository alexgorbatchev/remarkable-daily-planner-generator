import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { readBlocks } from "rmscene-ts";

async function nativeStrokes(file: string) {
  return readBlocks(await Bun.file(file).bytes()).filter((block) => block.kind === "sceneLineItem");
}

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

test("ink-page renders a diagram standalone or from Markdown next to the asset", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ink-page-"));
  try {
    const diagram = join(directory, "data flow.diagram.json");
    const source = join(directory, "notes.md");
    const standalone = join(directory, "diagram.rm");
    const embedded = join(directory, "notes.rm");
    await Bun.write(
      diagram,
      JSON.stringify({
        width: 200,
        height: 100,
        nodes: [{ id: "a", name: "Read", x: 20, y: 20, width: 120, height: 60 }],
      }),
    );
    await Bun.write(source, "![Flow](data%20flow.diagram.json)");
    for (const [input, output] of [
      [diagram, standalone],
      [source, embedded],
    ] as const) {
      const result = Bun.spawnSync(["just", "ink-page", input, output]);
      expect(result.stderr.toString()).toBe("");
      expect(result.exitCode).toBe(0);
    }
    const strokes = await nativeStrokes(standalone);
    expect(strokes.length).toBeGreaterThan(1);
    expect(await nativeStrokes(embedded)).toEqual(strokes);
    const failed = join(directory, "missing.rm");
    await Bun.write(source, "Intro\n![Flow](missing.diagram.json)");
    const result = Bun.spawnSync(["just", "ink-page", source, failed]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toMatch(/Line 2.*missing\.diagram\.json/);
    expect(await Bun.file(failed).exists()).toBe(false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
