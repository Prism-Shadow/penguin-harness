/**
 * Shortens the JSON Schema of a tool's arguments until it fits a limit. Each step takes away what
 * a model needs least: first annotations, last what lies deep inside. Names, types and what is
 * required at the top stay to the end. The server's own schema still checks the arguments, so a
 * shortened one can cost a turn, never let a wrong call through.
 */
type Schema = Record<string, unknown>;
type Change = (node: Schema, depth: number) => Schema;

export interface CompactedSchema {
  text: string;
  /** Something was left out. */
  shortened: boolean;
}

/** `schema` as JSON of at most `limit` characters, or `null` when not even its outline fits. */
export function compactSchema(schema: Schema, limit: number): CompactedSchema | null {
  let current: unknown = schema;
  const text = JSON.stringify(current);
  if (text.length <= limit) return { text, shortened: false };
  for (const step of STEPS) {
    current = pruneDefinitions(step(current));
    const shorter = JSON.stringify(current);
    if (shorter.length <= limit) return { text: shorter, shortened: true };
  }
  return null;
}

const STEPS: ((schema: unknown) => unknown)[] = [
  (schema) => walk(schema, (node) => omit(node, ANNOTATIONS)),
  // From here on schemas lose what they demand, and a `not` that demands less forbids more.
  (schema) => cut(schema, (node) => clipTexts(omit(node, ["not"]), 200, 30)),
  (schema) => cut(schema, (node, depth) => (depth > 1 ? omit(node, ["description"]) : node)),
  (schema) => cut(schema, (node, depth) => (depth >= 3 ? outline(node) : node)),
  (schema) => cut(schema, (node, depth) => (depth >= 1 ? clipTexts(outline(node), 80, 10) : node)),
  (schema) => cut(schema, (node, depth) => (depth >= 1 ? omit(node, ["description"]) : node)),
  requiredOnly,
];

const ANNOTATIONS = [
  "$schema",
  "$id",
  "$comment",
  "title",
  "examples",
  "example",
  "deprecated",
  "readOnly",
  "writeOnly",
];

/** Keywords holding one schema, a list of them, and a map of them. */
const ONE = [
  "items",
  "additionalProperties",
  "contains",
  "propertyNames",
  "unevaluatedItems",
  "unevaluatedProperties",
  "if",
  "then",
  "else",
];
const CONDITION = ["if", "then", "else"];
const MANY = ["anyOf", "oneOf", "allOf", "prefixItems"];
const NAMED = ["properties", "patternProperties", "dependentSchemas", "$defs", "definitions"];

function isSchema(value: unknown): value is Schema {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * `schema` with `change` applied to it and to every schema inside it. Knows which keys hold
 * schemas: a parameter may well be called `title` or `description`. `depth` counts the levels of
 * parameters above; the branches of a composition are on the level of the whole.
 */
function walk(
  schema: unknown,
  change: Change,
  depth = 0,
  finish: (node: Schema, before: Schema) => Schema = (node) => node,
): unknown {
  if (!isSchema(schema)) return schema;
  const node: Schema = { ...change(schema, depth) };
  for (const key of ONE) if (key in node) node[key] = walk(node[key], change, depth + 1, finish);
  for (const key of MANY) {
    const branches = node[key];
    if (Array.isArray(branches)) node[key] = branches.map((b) => walk(b, change, depth, finish));
  }
  for (const key of NAMED) {
    const map = node[key];
    if (!isSchema(map)) continue;
    node[key] = Object.fromEntries(
      Object.entries(map).map(([name, value]) => [name, walk(value, change, depth + 1, finish)]),
    );
  }
  return finish(node, schema);
}

/**
 * {@link walk} for a change that takes demands away. A condition that lost one would hold more
 * often than the server's and ask for what it doesn't, so it goes as a whole; so does one with a
 * reference, since what it refers to is cut elsewhere.
 */
function cut(schema: unknown, change: Change): unknown {
  return walk(schema, change, 0, (node, before) => {
    if (!("if" in node)) return node;
    const demands = demandsOf(node);
    return demands === demandsOf(before) && !demands.includes('"$ref"')
      ? node
      : omit(node, CONDITION);
  });
}

/** What a node's condition demands, without what it only tells. */
function demandsOf(node: Schema): string {
  const told = [...ANNOTATIONS, "description"];
  return JSON.stringify(CONDITION.map((key) => walk(node[key], (inner) => omit(inner, told))));
}

function omit(node: Schema, keys: readonly string[]): Schema {
  return Object.fromEntries(Object.entries(node).filter(([key]) => !keys.includes(key)));
}

function clipTexts(node: Schema, length: number, values: number): Schema {
  const { enum: choices } = node;
  const description =
    typeof node["description"] === "string" ? clip(node["description"], length) : undefined;
  if (!Array.isArray(choices) || choices.length <= values) {
    return description === undefined ? node : { ...node, description };
  }
  // Without its choices rather than with a few of them, which would read as all there are.
  const some = choices.slice(0, 5).map((choice) => JSON.stringify(choice));
  const about = `one of ${choices.length} values, such as ${some.join(", ")}`;
  return {
    ...node,
    enum: undefined,
    description: description ? `${description} (${about})` : about,
  };
}

/** What a node is, without what is in it. */
function outline(node: Schema): Schema {
  const { type, enum: choices, const: value, format, description } = node;
  const branches = [node["anyOf"], node["oneOf"]].find((list) => Array.isArray(list)) ?? [];
  const types = (branches as unknown[]).map((branch) => (isSchema(branch) ? branch["type"] : null));
  const kind =
    type ??
    ("properties" in node
      ? "object"
      : types.length > 0 && types.every((t) => typeof t === "string")
        ? [...new Set(types)]
        : undefined);
  return JSON.parse(
    JSON.stringify({ type: kind, enum: choices, const: value, format, description }),
  );
}

/** The parameters a call can't do without; `additionalProperties` says that there are others. */
function requiredOnly(schema: unknown): unknown {
  if (!isSchema(schema)) return schema;
  const { type, required, properties } = schema;
  const names = Array.isArray(required) ? required : [];
  return {
    type,
    required,
    properties: Object.fromEntries(
      Object.entries(isSchema(properties) ? properties : {}).filter(([name]) =>
        names.includes(name),
      ),
    ),
    additionalProperties: true,
  };
}

/** Drops the definitions nothing refers to any more. */
function pruneDefinitions(schema: unknown): unknown {
  if (!isSchema(schema)) return schema;
  let node = schema;
  for (const key of ["$defs", "definitions"]) {
    const definitions = node[key];
    if (!isSchema(definitions)) continue;
    const used = new Set<string>();
    const visit = (value: unknown): void => {
      for (const [, name] of JSON.stringify(value).matchAll(
        /"\$ref":"#\/(?:\$defs|definitions)\/([^"/]+)/g,
      )) {
        const at = pointerName(name!);
        if (used.has(at) || !Object.hasOwn(definitions, at)) continue;
        used.add(at);
        visit(definitions[at]);
      }
    };
    const rest = omit(node, [key]);
    visit(rest);
    const kept = Object.entries(definitions).filter(([name]) => used.has(name));
    node = kept.length > 0 ? { ...rest, [key]: Object.fromEntries(kept) } : rest;
  }
  return node;
}

/** The name a `$ref` spells, percent-encoded or, as a server may write it, not. */
function pointerName(name: string): string {
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    // A percent sign that encodes nothing.
  }
  return decoded.replaceAll("~1", "/").replaceAll("~0", "~");
}

/** `text` cut to `length` characters, the ellipsis included, never through a surrogate pair. */
export function clip(text: string, length: number): string {
  if (text.length <= length) return text;
  return `${text
    .slice(0, Math.max(0, length - 1))
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd()}…`;
}
