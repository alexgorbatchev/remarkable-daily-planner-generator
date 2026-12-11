import { readFileSync } from "node:fs";
import { link, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { renderPage } from "./index.ts";

const [, , source, output] = Bun.argv;
try {
  if (!source || !output) throw new Error("Usage: just ink-page SOURCE.md|SOURCE.diagram.json OUTPUT.rm");
  const page = renderPage(await Bun.file(source).text(), {
    format: source.toLowerCase().endsWith(".diagram.json") ? "diagram" : "markdown",
    loadDiagram: (path) => readFileSync(resolve(dirname(source), path), "utf8"),
  });
  const staging = await mkdtemp(join(dirname(output), ".ink-page-"));
  try {
    const staged = join(staging, "page.rm");
    await Bun.write(staged, page);
    // Publish complete bytes atomically. link fails if anything already occupies the destination.
    await link(staged, output);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
} catch (error) {
  if (error instanceof Error && "code" in error && error.code === "EEXIST") {
    console.error(`Output already exists: ${output}. Choose a new output path.`);
  } else {
    console.error(error instanceof Error ? error.message : error);
  }
  process.exitCode = 1;
}
