/** Turns an MCP tool result into what the model reads: text, images and a note. */
import type { CallToolResult, Tool } from "@modelcontextprotocol/client";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { describeError, redact, type GivenValue } from "./redaction.js";

export interface ProjectedResult {
  text: string;
  images: string[];
  /** The tool itself reported a failure (`isError`). */
  failed: boolean;
  /** What the harness adds outside the output's length limit. */
  note?: string;
}

/** `result` as the model reads it, with the values the server was `given` shown as their references. */
export function projectToolResult(
  result: CallToolResult,
  tool: Tool | undefined,
  given: readonly GivenValue[],
): ProjectedResult {
  const rendered = renderCallToolResult(result);
  const failed = result.isError === true;
  const text =
    rendered.text === "" && failed && rendered.images.length === 0
      ? "[tool reported an error with no message]"
      : redact(rendered.text, given);
  const mismatch = failed ? undefined : outputMismatch(result, tool);
  return {
    text,
    images: rendered.images,
    failed,
    ...(mismatch !== undefined
      ? {
          note: `[warning: this result doesn't match the tool's output schema: ${redact(mismatch, given)}]`,
        }
      : {}),
  };
}

/**
 * Flattens a CallToolResult into Environment's output shape: joined text plus data-URL
 * images. Defensive against loosely-shaped blocks — an unknown block type becomes a
 * placeholder line instead of an exception.
 */
export function renderCallToolResult(result: CallToolResult): { text: string; images: string[] } {
  const parts: string[] = [];
  const images: string[] = [];
  for (const block of result.content ?? []) {
    const b = block as Record<string, unknown>;
    switch (b["type"]) {
      case "text":
        if (typeof b["text"] === "string") parts.push(b["text"]);
        break;
      case "image":
        images.push(`data:${String(b["mimeType"])};base64,${String(b["data"])}`);
        break;
      case "audio":
        parts.push(`[audio content: ${String(b["mimeType"])}]`);
        break;
      case "resource_link":
        parts.push(
          `[resource: ${String(b["uri"])}]` +
            (typeof b["description"] === "string" ? ` ${b["description"]}` : ""),
        );
        break;
      case "resource": {
        const resource = b["resource"] as Record<string, unknown> | undefined;
        if (resource && typeof resource["text"] === "string") {
          parts.push(resource["text"]);
        } else {
          parts.push(`[resource: ${String(resource?.["uri"] ?? "unknown")} (binary)]`);
        }
        break;
      }
      default:
        parts.push(`[unsupported content type: ${String(b["type"])}]`);
    }
  }
  let text = parts.join("\n");
  // Servers with an outputSchema may return structured output only; serialize it rather
  // than handing the model an empty result (when text blocks exist they already carry the
  // serialized form per spec guidance, so this stays duplication-free).
  if (text === "" && result.structuredContent !== undefined) {
    text = JSON.stringify(result.structuredContent, null, 2);
  }
  return { text, images };
}

type Check = (value: unknown) => string | undefined;
const checks = new WeakMap<object, Check>();
let validator: AjvJsonSchemaValidator | undefined;

/**
 * How a result breaks the output schema of its tool; undefined when it doesn't, or when there
 * is no schema to go by. Checked here and not by the SDK, which throws the result away: the tool
 * has run, and a model that sees a failure may run it again.
 */
function outputMismatch(result: CallToolResult, tool: Tool | undefined): string | undefined {
  const schema = tool?.outputSchema;
  if (schema === undefined) return undefined;
  if (result.structuredContent === undefined) return "it has no structured content";
  let check = checks.get(schema);
  if (check === undefined) {
    check = compile(schema);
    checks.set(schema, check);
  }
  return check(result.structuredContent);
}

function compile(schema: NonNullable<Tool["outputSchema"]>): Check {
  try {
    validator ??= new AjvJsonSchemaValidator();
    const validate = validator.getValidator(schema as Parameters<typeof validator.getValidator>[0]);
    return (value) => {
      try {
        const verdict = validate(value);
        return verdict.valid ? undefined : verdict.errorMessage;
      } catch (err) {
        return describeError(err);
      }
    };
  } catch {
    // A schema nobody can read says nothing about the result.
    return () => undefined;
  }
}
