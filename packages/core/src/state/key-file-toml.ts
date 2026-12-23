/**
 * Parsing the TOML files that hold keys: a Project's `.project_config.toml` and an Agent's
 * `.vault.toml`. The parser's own errors quote the lines around the fault, and an error's text ends
 * up in logs and answers, so what is thrown here names the place alone.
 */
import { TomlError, parse } from "smol-toml";

/** The file's table; an empty one for an empty file. Throws `not valid TOML (line L, column C)`. */
export function parseKeyFileToml(text: string): Record<string, unknown> {
  try {
    return (parse(text) ?? {}) as Record<string, unknown>;
  } catch (err) {
    const at = err instanceof TomlError ? ` (line ${err.line}, column ${err.column})` : "";
    throw new Error(`not valid TOML${at}`);
  }
}
