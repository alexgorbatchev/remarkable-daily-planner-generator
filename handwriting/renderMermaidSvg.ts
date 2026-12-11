// Keep the page API synchronous while Mermaid loads just the parser and layout for this diagram.
export function renderMermaidSvg(source: string): string {
  const result = Bun.spawnSync([process.execPath, import.meta.path], {
    stdin: Buffer.from(source),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.toString().trim() || "Mermaid rendering failed");
  }
  return result.stdout.toString();
}

async function renderFromStdin(): Promise<void> {
  const { createMermaid } = await import("mermaid");
  const renderer = createMermaid();
  renderer.initialize({
    deterministic: true,
    securityLevel: "strict",
    linkSchemes: [],
    output: { cssVariables: false },
    theme: "neutral",
    themeVariables: { xyChart: { plotColorPalette: "#748aa1, #202020, #386959, #ab752e" } },
    fontFamily: "sans-serif",
  });
  const { svg } = await renderer.render("planner-diagram", await Bun.stdin.text());
  if (/<image\b/i.test(svg)) throw new Error("Mermaid image nodes cannot be rendered as offline ink");
  await Bun.write(Bun.stdout, svg);
}

if (import.meta.main) {
  renderFromStdin().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
