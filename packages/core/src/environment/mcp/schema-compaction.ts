/**
 * Shortens the JSON Schema of a tool's arguments until it fits a limit, in three steps: fewer
 * words, then two levels of parameters, then the names and types at the top. The server's own
 * schema still checks the arguments, so a shortened one can cost a turn, never let a wrong call
 * through.
 */
type Schema = Record<string, unknown>;

export interface CompactedSchema {
  text: string;
  /** Something was left out. */
  shortened: boolean;
}

/** `schema` as JSON of at most `limit` characters, or `null` when not even its outline fits. */
export function compactSchema(schema: Schema, limit: number): CompactedSchema | null {
  const text = JSON.stringify(schema);
  if (text.length <= limit) return { text, shortened: false };
  const steps = [
    () => fewerWords(schema),
    () => outline(schema, schema, 2, 120),
    () => outline(schema, schema, 1, 0),
  ];
  for (const step of steps) {
    const shorter = JSON.stringify(step());
    if (shorter.length <= limit) return { text: shorter, shortened: true };
  }
  return null;
}

const ANNOTATIONS = ["$schema", "$id", "$comment", "title", "examples"];
/** Keywords whose value is meant literally: what looks like an annotation in it is none. */
const LITERAL = ["const", "enum", "default"];

function isSchema(value: unknown): value is Schema {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The same demands, told shortly. A parameter may well be called `title`: its value is a schema
 * then, an annotation's never is.
 */
function fewerWords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fewerWords);
  if (!isSchema(value)) return value;
  const kept = Object.entries(value).filter(
    ([key, inner]) => isSchema(inner) || !ANNOTATIONS.includes(key),
  );
  return Object.fromEntries(
    kept.map(([key, inner]) => {
      if (LITERAL.includes(key)) return [key, inner];
      if (key === "description" && typeof inner === "string") return [key, clip(inner, 200)];
      return [key, fewerWords(inner)];
    }),
  );
}

/**
 * The parameters down to `levels` by name, type and what is required, their descriptions within
 * `words` characters. Conditions and a `not` go as a whole: a part of one would say something
 * false.
 */
function outline(value: unknown, root: Schema, levels: number, words: number): unknown {
  if (!isSchema(value)) return value;
  // What a reference leads to is told by its type alone, so that a circle of them ends.
  const node = typeof value["$ref"] === "string" ? { ...referred(value["$ref"], root) } : value;
  const inside = levels > 0 && node === value;
  const { format, required, properties, items, enum: choices } = node;
  const told = [value["description"] ?? node["description"]].filter((t) => typeof t === "string");
  const out: Schema = { type: typeOf(node), format };
  if ("const" in node) out["const"] = node["const"];
  if (Array.isArray(choices)) {
    // Without its choices rather than with a few of them, which would read as all there are.
    if (choices.length <= 30) out["enum"] = choices;
    else told.push(`one of ${choices.length} values, such as ${JSON.stringify(choices[0])}`);
  }
  if (words > 0 && told.length > 0) out["description"] = clip(told.join("; "), words);
  for (const key of ["anyOf", "oneOf", "allOf"]) {
    const branches = node[key];
    if (inside && Array.isArray(branches)) {
      out[key] = branches.map((branch) => outline(branch, root, levels - 1, words));
    }
  }
  if (inside && isSchema(properties)) {
    out["required"] = required;
    out["properties"] = Object.fromEntries(
      Object.entries(properties).map(([name, inner]) => [
        name,
        outline(inner, root, levels - 1, words),
      ]),
    );
  }
  if (inside && isSchema(items)) out["items"] = outline(items, root, levels - 1, words);
  return out;
}

/** A node's own type, or those of its branches. */
function typeOf({ type, properties, anyOf, oneOf }: Schema): unknown {
  if (type !== undefined) return type;
  if (isSchema(properties)) return "object";
  const branches = [anyOf, oneOf].find(Array.isArray) ?? [];
  const types = new Set(branches.map((branch: unknown) => isSchema(branch) && branch["type"]));
  return types.size > 0 && [...types].every((t) => typeof t === "string") ? [...types] : undefined;
}

/** What a reference inside `root` leads to; nothing when it leads nowhere. */
function referred(ref: string, root: Schema): Schema {
  let at: unknown = root;
  for (const part of ref.split("/").slice(1)) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    at = isSchema(at) && Object.hasOwn(at, key) ? at[key] : undefined;
  }
  return isSchema(at) ? at : {};
}

/** `text` cut to `length` characters, the ellipsis included, never through a surrogate pair. */
export function clip(text: string, length: number): string {
  if (text.length <= length) return text;
  return `${text
    .slice(0, Math.max(0, length - 1))
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd()}…`;
}
