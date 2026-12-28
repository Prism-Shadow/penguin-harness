/**
 * Parsing the files that hold keys: a Project's `.project_config.toml`, an Agent's `.vault.toml`,
 * and an Agent's `system_config.yaml`, whose MCP servers can carry a token. The parsers' own errors
 * quote the lines around the fault, and an error's text ends up in logs and answers, so what is
 * thrown here names the place alone.
 */
import { TomlError, parse as parseToml } from "smol-toml";
import { YAMLParseError, parse as parseYaml } from "yaml";

const place = (at: { line: number; col: number } | undefined): string =>
  at === undefined ? "" : ` (line ${at.line}, column ${at.col})`;

/** The file's table; an empty one for an empty file. Throws `not valid TOML (line L, column C)`. */
export function parseKeyFileToml(text: string): Record<string, unknown> {
  try {
    return (parseToml(text) ?? {}) as Record<string, unknown>;
  } catch (err) {
    const at = err instanceof TomlError ? { line: err.line, col: err.column } : undefined;
    throw new Error(`not valid TOML${place(at)}`);
  }
}

/**
 * What a `system_config.yaml` holds; null for an empty file. Throws `system_config.yaml is not
 * valid YAML (line L, column C)`. The parser's warnings, which quote lines as well, are not printed.
 */
export function parseSystemConfigYaml(text: string): unknown {
  try {
    return parseYaml(text, { logLevel: "error" }) as unknown;
  } catch (err) {
    const at = err instanceof YAMLParseError ? err.linePos?.[0] : undefined;
    throw new Error(`system_config.yaml is not valid YAML${place(at)}`);
  }
}
