/**
 * A Project's `.project_config.toml` as a backup carries it: every `api_key` at any depth is taken
 * out (with the `created_at` that dates it), and so is the `plugins` table, which the plugin-list
 * part owns and whose `[plugins.<machineId>]` tables are keyed by the source server's machines.
 * What it records is where a key was, as the Models page names the place: a provider group's id,
 * or `<provider> › <model_id>` for a model's own key.
 */
import { parse, stringify } from "smol-toml";

const KEY = "api_key";

export interface StrippedConfig {
  text: string;
  keys: string[];
}

function isTable(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
}

/** Whether `table` holds a key worth naming (a blank one is none). */
const holdsKey = (table: Record<string, unknown>) =>
  typeof table[KEY] === "string" && (table[KEY] as string).trim() !== "";

function strip(node: unknown): void {
  if (Array.isArray(node)) {
    node.forEach(strip);
    return;
  }
  if (!isTable(node)) return;
  if (KEY in node) {
    delete node[KEY];
    delete node.created_at;
  }
  for (const value of Object.values(node)) strip(value);
}

/** The places of the keys `doc` holds, as the page names them. */
export function keyPlaces(doc: Record<string, unknown>): string[] {
  const places: string[] = [];
  const providers = isTable(doc.providers) ? doc.providers : {};
  for (const [id, table] of Object.entries(providers)) {
    if (isTable(table) && holdsKey(table)) places.push(id);
  }
  for (const row of Array.isArray(doc.models) ? doc.models : []) {
    if (isTable(row) && holdsKey(row))
      places.push(`${String(row.provider)} › ${String(row.model_id)}`);
  }
  return places;
}

/** `text` without its keys and its plugin tables; null when it cannot be parsed. */
export function stripConfig(text: string): StrippedConfig | null {
  let doc: Record<string, unknown>;
  try {
    doc = parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const keys = keyPlaces(doc);
  delete doc.plugins;
  strip(doc);
  return { text: stringify(doc), keys };
}
