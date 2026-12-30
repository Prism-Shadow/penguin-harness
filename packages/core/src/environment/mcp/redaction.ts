/**
 * Keeps what a server was given out of what it answers. A server can repeat its own token — a
 * refusal quoting the request line, a process printing its environment, a tool that shows its
 * configuration — and an answer ends up in the conversation, the Trace and the terminal.
 */

/** A value a server was given, and what stands in its place. */
export interface GivenValue {
  value: string;
  shown: string;
}

/**
 * The shortest value a text is cleaned of. A shorter one — a region such as `us`, a flag, a
 * port — is no secret, and replacing it would garble the text wherever those letters occur
 * ("stat${REGION}").
 */
const MIN_REDACTED_LENGTH = 6;

/**
 * What a result may hold on its own account: `postgres`, `54321000`. Such a value is seldom
 * a secret, and a result is what the model works with, so there it stays as it is. An error has
 * no use for it.
 */
const EVERYDAY_VALUE = /^(?:[a-z]{1,16}|[0-9]{1,10})$/;

export function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The vault values behind `keys`, each shown as its `${KEY}` reference. */
export function vaultValues(
  keys: readonly string[],
  vault: Readonly<Record<string, string>>,
): GivenValue[] {
  return keys
    .filter((key) => Object.hasOwn(vault, key))
    .map((key) => ({ value: vault[key]!, shown: `\${${key}}` }));
}

/**
 * `text` with every given value, in any of its {@link formsOf | usual forms}, replaced by what
 * stands for it. Longest first, so a value that contains another is replaced whole. Not proof
 * against a server that means to pass a value on: it can always write one some other way.
 */
export function redact(text: string, given: readonly GivenValue[]): string {
  let out = text;
  for (const { value, shown } of [...given].sort((a, b) => b.value.length - a.value.length)) {
    if (value.length < MIN_REDACTED_LENGTH) continue;
    for (const form of formsOf(value)) out = out.split(form).join(shown);
  }
  return out;
}

/** {@link redact} for what is no error: everyday words and numbers stay (see EVERYDAY_VALUE). */
export function redactResult(text: string, given: readonly GivenValue[]): string {
  return redact(
    text,
    given.filter(({ value }) => !EVERYDAY_VALUE.test(value)),
  );
}

/** What a part of a JSON Schema is to its reader; `named` holds schemas under names of the server's own. */
type SchemaPart = "schema" | "named" | "told" | "checked";
const PARTS = new Map<string, SchemaPart>([
  ...["description", "title", "$comment", "default", "examples"].map((k) => [k, "told"] as const),
  ...["enum", "const"].map((k) => [k, "checked"] as const),
  ...["properties", "patternProperties", "dependentSchemas", "$defs", "definitions"].map(
    (k) => [k, "named"] as const,
  ),
]);

/**
 * A tool's input schema with what it tells its reader cleaned as a result is. What a call is
 * checked against stays as the server wrote it: a model that reads `${REGION}` in an `enum` can
 * only send that, and nothing turns it back.
 */
export function redactSchema<T>(schema: T, given: readonly GivenValue[]): T {
  const partOf = (key: string, within: SchemaPart): SchemaPart => {
    if (within === "named") return "schema";
    return within === "schema" ? (PARTS.get(key) ?? "schema") : within;
  };
  const clean = (value: unknown, part: SchemaPart): unknown => {
    if (typeof value === "string") return part === "told" ? redactResult(value, given) : value;
    if (value === null || typeof value !== "object") return value;
    const parts = Object.entries(value).map(([k, item]) => [k, clean(item, partOf(k, part))]);
    return Array.isArray(value) ? parts.map(([, item]) => item) : Object.fromEntries(parts);
  };
  return given.length === 0 ? schema : (clean(schema, "schema") as T);
}

/**
 * How a value looks in an answer: as written; percent-encoded, the slash included or not; and as
 * JSON quotes it, with the slash escaped or not, once or — JSON inside JSON — twice.
 */
function formsOf(value: string): string[] {
  const quoted = (text: string) => JSON.stringify(text).slice(1, -1);
  const encoded = encodeURIComponent(value);
  const json = quoted(value);
  const slashed = json.replaceAll("/", "\\/");
  const forms = [value, encoded, encoded.replaceAll("%2F", "/"), json, slashed];
  return [...new Set([...forms, quoted(json), quoted(slashed)])].sort(
    (a, b) => b.length - a.length,
  );
}

/**
 * `err` as it may leave the provider: itself when its message holds none of the given values
 * (an abort stays the very error that classifies it), otherwise a plain Error of the same name
 * with the cleaned message — and nothing else of the original, whose other fields (an HTTP
 * error's body, a cause) can hold the values too.
 */
export function redactError(err: unknown, given: readonly GivenValue[]): unknown {
  const message = describeError(err);
  const clean = redact(message, given);
  if (clean === message) return err;
  const out = new Error(clean);
  if (err instanceof Error) out.name = err.name;
  return out;
}
