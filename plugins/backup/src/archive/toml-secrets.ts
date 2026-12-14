/**
 * Taking the secrets out of a Project's `.project_config.toml` for the copy under `data/`: every
 * string under {@link PROJECT_CONFIG_SECRET_KEY}, at any depth, is recorded with its key path and
 * deleted. A file with none is copied byte for byte; one with some is written again from the
 * parsed document (the restore sets each value back at its key the same way).
 */
import { parse, stringify } from "smol-toml";
import type { SecretRecord } from "@prismshadow/penguin-core/backup";
import { PROJECT_CONFIG_SECRET_KEY } from "./secret-locations.js";

type TomlRecord = Extract<SecretRecord, { kind: "toml" }>;

export interface StrippedToml {
  /** The file without its secrets; null when it held none (copy it as it is). */
  text: string | null;
  records: TomlRecord[];
  places: string[];
}

function strip(
  node: unknown,
  at: Array<string | number>,
  rel: string,
  out: { records: TomlRecord[]; places: string[] },
): void {
  if (Array.isArray(node)) {
    node.forEach((item, i) => strip(item, [...at, i], rel, out));
    return;
  }
  if (node === null || typeof node !== "object" || node instanceof Date) return;
  const table = node as Record<string, unknown>;
  for (const [k, v] of Object.entries(table)) {
    if (k === PROJECT_CONFIG_SECRET_KEY && typeof v === "string") {
      if (v !== "") {
        out.records.push({ kind: "toml", path: rel, key: [...at, k], value: v });
        out.places.push(`${rel}: ${[...at, k].join(".")}`);
      }
      delete table[k];
    } else {
      strip(v, [...at, k], rel, out);
    }
  }
}

/** `text` (the file at `rel`, relative to the data root) without its secrets. */
export function stripTomlSecrets(text: string, rel: string): StrippedToml {
  let doc: Record<string, unknown>;
  try {
    doc = parse(text) as Record<string, unknown>;
  } catch {
    // Not parseable: no key can be found in it, so nothing can be told apart; it is left out of
    // the copy rather than carried with whatever it holds.
    return { text: "", records: [], places: [`${rel}: unreadable, not backed up`] };
  }
  const out = { records: [] as TomlRecord[], places: [] as string[] };
  strip(doc, [], rel, out);
  if (out.records.length === 0 && !text.includes(PROJECT_CONFIG_SECRET_KEY)) {
    return { text: null, ...out };
  }
  return { text: stringify(doc), ...out };
}
