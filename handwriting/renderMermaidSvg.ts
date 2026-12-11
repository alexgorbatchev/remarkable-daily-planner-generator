import type { FlowModel } from "@mermaid-js/diagram-flowchart";
import type { SankeyModel } from "@mermaid-js/diagram-sankey";
import type { SequenceLayout } from "@mermaid-js/diagram-sequence";
import type { XyChartModel } from "@mermaid-js/diagram-xychart";
import type { MermaidConfig, Prepared } from "mermaid";

const SERIES_INKS = ["#202020", "#748aa1", "#386959", "#ab4030"];
// The widest sequence heads reach 10 SVG units into the shaft. A number badge has radius 12 plus 2 padding.
const SEQUENCE_HEAD_WIDTH = 10;
const SEQUENCE_BADGE_CLEARANCE = 14;

function placeSequenceMessageLabel(message: SequenceLayout["messages"][number]) {
  const { label, startX, stopX, number } = message;
  if (!label || message.self || message.central) return message;
  const left = label.x;
  const right = left + label.width;
  if (left < Math.min(startX, stopX) + SEQUENCE_HEAD_WIDTH || right > Math.max(startX, stopX) - SEQUENCE_HEAD_WIDTH)
    return message;
  if (number && left < number.x + SEQUENCE_BADGE_CLEARANCE && right > number.x - SEQUENCE_BADGE_CLEARANCE)
    return message;
  // Leave one pen stroke between the measured text box and the shaft, including on wrapped messages.
  const y = Math.max(label.y, message.y - label.height - 1.5);
  return { ...message, label: { ...label, y } };
}

// These plugins supply their own palettes even under Mermaid's neutral theme.
// Set defaults through Mermaid so source-level styles and palettes retain precedence.
function inkDefaults({ diagramType, parse, config }: Prepared): MermaidConfig {
  switch (diagramType) {
    case "xychart": {
      const { plots } = parse.model as XyChartModel;
      const counts = { bar: 0, line: 0 };
      const palette = plots.map(({ kind }) => SERIES_INKS[counts[kind]++ % SERIES_INKS.length]);
      return { themeVariables: { xyChart: { plotColorPalette: palette.join(", ") } } };
    }
    case "pie":
      return {
        themeVariables: Object.fromEntries(
          Array.from({ length: 12 }, (_, i) => [`pie${i + 1}`, SERIES_INKS[i % SERIES_INKS.length]]),
        ),
      };
    case "journey":
      return {
        journey: config.journey?.actorColours?.length ? {} : { actorColours: SERIES_INKS },
        themeVariables: { faceColor: "#eee" },
      };
    case "c4":
      return {
        c4: Object.fromEntries(
          Object.keys(config.c4 ?? {})
            .filter((key) => key.endsWith("_bg_color") || key.endsWith("_border_color"))
            .map((key) => [key, key.endsWith("_bg_color") ? "#eee" : "#202020"]),
        ),
        themeVariables: Object.fromEntries(
          ["Person", "SoftwareSystem", "Container", "Component"].flatMap((kind) =>
            ["Color", "Border"].map((role) => [`c4${kind}${role}`, "#202020"]),
          ),
        ),
      };
    case "sankey": {
      const { nodes, links } = parse.model as SankeyModel;
      // A split or merge gives the viewer multiple flows to tell apart.
      const sources = new Set(links.map(({ source }) => source));
      const targets = new Set(links.map(({ target }) => target));
      if (sources.size < links.length || targets.size < links.length) return {};
      return { sankey: { nodeColors: Object.fromEntries(nodes.map(({ id }) => [id, SERIES_INKS[0]!])) } };
    }
    default:
      return {};
  }
}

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
    flowchart: { minNodeWidth: 24, padding: 10 },
    theme: "neutral",
    fontFamily: "sans-serif",
  });
  const source = await Bun.stdin.text();
  const prepared = await renderer.prepare(source);
  const defaults = inkDefaults(prepared);
  const sequence = prepared.config.sequence;
  if (prepared.diagramType === "sequence" && sequence?.boxMargin === undefined && sequence?.wrapPadding === undefined) {
    await renderer.registerExternalDiagrams([
      {
        id: "notebook-sequence-labels",
        postLayout(laid) {
          if (laid.kind !== "custom" || laid.diagram !== "sequence") return laid;
          const layout = laid.layout as SequenceLayout;
          return { ...laid, layout: { ...layout, messages: layout.messages.map(placeSequenceMessageLabel) } };
        },
      },
    ]);
  }
  if (prepared.diagramType === "flowchart-v2") {
    const { config, parse } = prepared;
    const model = parse.model as FlowModel;
    if (
      config.layout === "layered" &&
      !config.curve &&
      !config.flowchart?.curve &&
      !model.defaultInterpolate &&
      !model.edges.some((edge) => edge.interpolate)
    ) {
      defaults.layout = "notebook";
      renderer.registerLayoutLoaders([
        { name: "notebook", loader: async () => (await import("./layoutMermaidFlowchart.ts")).layoutMermaidFlowchart },
      ]);
    }
  }
  const { svg } = await renderer.render("planner-diagram", source, { config: defaults });
  if (/<image\b/i.test(svg)) throw new Error("Mermaid image nodes cannot be rendered as offline ink");
  await Bun.write(Bun.stdout, svg);
}

if (import.meta.main) {
  renderFromStdin().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
