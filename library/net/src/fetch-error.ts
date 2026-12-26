/**
 * A failed fetch in words a person can act on. undici rejects with a bare `TypeError: fetch
 * failed` and keeps what actually happened underneath it, in `cause`: the resolver's miss, the
 * refused or reset connection, the certificate the TLS handshake would not accept, the proxy
 * that would not open a tunnel. When a host resolves to several addresses and each was tried,
 * that cause is an `AggregateError` whose own message is empty and whose `errors` each say what
 * happened at one address. A message that stops at the outermost layer therefore says nothing
 * about why; this walks the chain and keeps every layer that says something.
 */

/** One layer's own words: its message, with its `code` when the message does not already say it. */
function layerWords(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const { code } = err as { code?: unknown };
  const message = err.message.trim();
  if (typeof code === "string" && code !== "" && !message.includes(code)) {
    return message === "" ? code : `${message} [${code}]`;
  }
  return message === "" ? err.name : message;
}

/**
 * The failure as one line: the outermost message, then what lay under it in parentheses —
 * `fetch failed (getaddrinfo ENOTFOUND example.com)`, or for several addresses
 * `fetch failed (connect ETIMEDOUT 192.0.2.1:443; connect ENETUNREACH 2001:db8::1:443)`. A layer
 * that only repeats the one above it is left out, and the walk stops at a depth no real chain
 * reaches, so a cause that loops back on itself cannot hang it.
 */
export function fetchFailureText(err: unknown): string {
  const head = layerWords(err);
  const under: string[] = [];
  const seen = new Set<object>();
  const push = (words: string): void => {
    if (words !== "" && words !== head && !under.includes(words)) under.push(words);
  };
  const walk = (node: unknown, depth: number): void => {
    if (node === undefined || node === null || depth >= 8) return;
    if (typeof node === "object") {
      if (seen.has(node)) return;
      seen.add(node);
    }
    if (node instanceof AggregateError && node.errors.length > 0) {
      // Node's happy-eyeballs AggregateError carries an empty message and repeats the first
      // leaf's errno on `.code`; only surface a non-empty aggregate message as its own layer.
      if (node !== err && node.message.trim() !== "") push(layerWords(node));
      for (const one of node.errors) {
        push(layerWords(one));
        if (one instanceof Error && one.cause !== undefined) walk(one.cause, depth + 1);
      }
      if (node.cause !== undefined) walk(node.cause, depth + 1);
      return;
    }
    if (node !== err) push(layerWords(node));
    if (node instanceof Error && node.cause !== undefined) walk(node.cause, depth + 1);
  };
  walk(err, 0);
  if (err instanceof AggregateError && head === "AggregateError" && under.length > 0) {
    return under.join("; ");
  }
  return under.length === 0 ? head : `${head} (${under.join("; ")})`;
}
