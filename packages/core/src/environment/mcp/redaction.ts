/**
 * Keeps what a server was given out of the error texts reported for it. A failure can repeat what
 * was sent — a refusal quoting the request line or a header, a process printing its environment on
 * stderr — and the text ends up in the conversation, the Trace and the terminal. The access tokens
 * of a sign-in are taken out of everything a server answers (see McpServerClient.withoutTokens).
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
 * `text` with every given value — as written, percent-encoded as a URL carries it, or escaped as
 * JSON quotes it — replaced by what stands for it. Longest first, so a value that contains another
 * is replaced whole.
 */
export function redact(text: string, given: readonly GivenValue[]): string {
  let out = text;
  for (const { value, shown } of [...given].sort((a, b) => b.value.length - a.value.length)) {
    if (value.length < MIN_REDACTED_LENGTH) continue;
    const forms = new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]);
    for (const form of forms) out = out.split(form).join(shown);
  }
  return out;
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
