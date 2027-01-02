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

function errorCode(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  const { code } = err as { code?: unknown };
  return typeof code === "string" && code !== "" ? code : null;
}

/**
 * The failure as one line: the outermost message, then what lay under it in parentheses —
 * `fetch failed (getaddrinfo ENOTFOUND example.com)`, or for several addresses
 * `fetch failed (connect ETIMEDOUT 192.0.2.1:443; connect ENETUNREACH 2001:db8::1:443)`. A layer
 * that only repeats the one above it is left out, and the walk stops at a depth no real chain
 * reaches, so a cause that loops back on itself cannot hang it.
 */
export function fetchFailureText(err: unknown): string {
  const seen = new Map<object, number>();
  const collect = (node: unknown, depth: number): { words: string[]; codes: Set<string> } => {
    const words: string[] = [];
    const codes = new Set<string>();
    if (node === undefined || node === null || depth >= 8) return { words, codes };
    if (typeof node === "object") {
      const prevDepth = seen.get(node);
      if (prevDepth !== undefined && prevDepth <= depth) return { words, codes };
      seen.set(node, depth);
    }
    const add = (w: string): void => {
      if (w !== "" && !words.includes(w)) words.push(w);
    };
    const code = errorCode(node);
    if (node instanceof AggregateError && node.errors.length > 0) {
      const childWords: string[] = [];
      const childCodes = new Set<string>();
      const merge = (sub: { words: string[]; codes: Set<string> }): void => {
        for (const w of sub.words) if (!childWords.includes(w)) childWords.push(w);
        for (const c of sub.codes) childCodes.add(c);
      };
      for (const one of node.errors) merge(collect(one, depth + 1));
      if (node.cause !== undefined) merge(collect(node.cause, depth + 1));
      // Node's happy-eyeballs AggregateError has an empty message and repeats a leaf's errno
      // on `.code`; omit the aggregate's own header only when its message is empty, children
      // rendered something, and its `.code` (if any) is already represented in child codes.
      const omitOwn =
        node.message.trim() === "" &&
        childWords.length > 0 &&
        (code === null || childCodes.has(code));
      if (!omitOwn) add(layerWords(node));
      for (const w of childWords) add(w);
      if (code !== null) codes.add(code);
      for (const c of childCodes) codes.add(c);
      return { words, codes };
    }
    add(layerWords(node));
    if (code !== null) codes.add(code);
    if (node instanceof Error && node.cause !== undefined) {
      const sub = collect(node.cause, depth + 1);
      for (const w of sub.words) add(w);
      for (const c of sub.codes) codes.add(c);
    }
    return { words, codes };
  };

  const { words } = collect(err, 0);
  if (words.length === 0) return layerWords(err);
  if (
    err instanceof AggregateError &&
    err.errors.length > 0 &&
    err.message.trim() === "" &&
    words[0] !== layerWords(err)
  ) {
    return words.join("; ");
  }
  const [head, ...under] = words;
  return under.length === 0 ? head! : `${head} (${under.join("; ")})`;
}
