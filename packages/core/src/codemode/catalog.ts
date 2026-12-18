import type { ToolDefinitionConfig } from "../interfaces/index.js";
import {
  type CompiledCodemodeDts,
  compareCodePoint,
  compileCodemodeDts,
  compileToolDeclaration,
} from "./dts-compiler.js";

export const CODEMODE_TOOL_NAME = "codemode";

const READ_FILE_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    {
      type: "object",
      properties: {
        kind: { const: "text", description: "Discriminant for UTF-8 text file content." },
        content: {
          type: "string",
          description: "Raw file text for the requested window without line-number prefixes.",
        },
        truncated: {
          type: "boolean",
          description: "True if a line was shortened or the file has more lines.",
        },
        nextOffset: {
          type: "number",
          description:
            "When present, the next 1-based line offset. A shortened line cannot be resumed.",
        },
      },
      required: ["kind", "content", "truncated"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { const: "image", description: "Discriminant for validated image files." },
        mimeType: { type: "string", description: "Detected image MIME type (e.g. image/png)." },
      },
      required: ["kind", "mimeType"],
      additionalProperties: false,
    },
  ],
};

const BUILTIN_CODEMODE_METADATA = {
  read_file: { outputSchema: READ_FILE_OUTPUT_SCHEMA, sequential: false },
};

/**
 * Enriches a `ToolDefinitionConfig` with its built-in CodeMode metadata (`outputSchema` and
 * `sequential`) when not already specified on the config object.
 */
export function withBuiltinCodemodeMetadata(
  definition: ToolDefinitionConfig,
  builtinKey: keyof typeof BUILTIN_CODEMODE_METADATA,
): ToolDefinitionConfig {
  const meta = BUILTIN_CODEMODE_METADATA[builtinKey];
  return {
    ...definition,
    outputSchema: definition.outputSchema ?? meta.outputSchema,
    sequential: definition.sequential ?? meta.sequential,
  };
}

interface ToolDescription {
  readonly name: string;
  readonly description: string;
  readonly namespace: string;
  readonly guidance?: string;
  readonly declaration: string;
  readonly truncated: boolean;
}

/** The prompt and the worker share a single snapshot of the assembled tools. */
export interface CodemodeToolCatalog {
  readonly entries: readonly ToolDefinitionConfig[];
  readonly byName: ReadonlyMap<string, ToolDefinitionConfig>;
  readonly compiledDts: CompiledCodemodeDts;
  describeTool(name: string): ToolDescription;
}

export function buildCodemodeToolCatalog(
  tools: readonly ToolDefinitionConfig[],
): CodemodeToolCatalog {
  const entries = Object.freeze(
    tools
      .filter(
        (tool) =>
          tool.name !== CODEMODE_TOOL_NAME &&
          !tool.codemodeExcluded &&
          tool.codemodeVisibility !== "direct-only",
      )
      .sort((a, b) => compareCodePoint(a.name, b.name))
      .map((tool) => Object.freeze(tool)),
  );
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const descriptions = new Map<string, ToolDescription>();
  return Object.freeze({
    entries,
    byName,
    compiledDts: compileCodemodeDts(entries, { includeInputPropertyComments: false }),
    describeTool(name: string) {
      const cached = descriptions.get(name);
      if (cached) return cached;
      const entry = byName.get(name);
      if (!entry) throw new Error(`Unknown CodeMode tool: ${name}`);
      const { namespace, declaration, truncated } = compileToolDeclaration(entry, {
        mode: "describe",
      });
      const description = Object.freeze({
        name,
        namespace,
        description: entry.description,
        ...(entry.guidance !== undefined ? { guidance: entry.guidance } : {}),
        declaration,
        truncated,
      });
      descriptions.set(name, description);
      return description;
    },
  });
}
