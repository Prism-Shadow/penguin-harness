/**
 * RFC 8785 (JSON Canonicalization Scheme) with no dependency.
 *
 * Every digest in the protocol covers JCS bytes, so two implementations that disagree on one
 * edge case disagree on every hash. Where V8's `JSON.stringify` already writes what the RFC
 * mandates it is used as is: numbers (§3.2.2.3 is the ECMAScript number-to-string algorithm)
 * and strings (§3.2.2.2: only `"`, `\` and controls escaped, lowercase `\u00xx`). Everything
 * else the RFC leaves to the serializer is decided here, strictly: a value JSON cannot hold is
 * an error, never silently dropped into a different digest.
 */

export class JcsError extends TypeError {
  constructor(message: string) {
    super(message);
    this.name = "JcsError";
  }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Object properties holding `undefined` are omitted (as `JSON.stringify` does); the root and array items may not be. */
export function canonicalize(value: unknown): string {
  if (value === undefined) throw new JcsError("JCS cannot serialize undefined");
  return write(value, new Set());
}

function write(value: unknown, ancestors: Set<object>): string {
  switch (typeof value) {
    case "string":
      // I-JSON (RFC 7493), which RFC 8785 assumes, forbids unpaired surrogates.
      if (LONE_SURROGATE.test(value)) throw new JcsError("JCS cannot serialize a lone surrogate");
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new JcsError(`JCS cannot serialize ${value}`);
      // -0 is "0" under the ECMAScript algorithm; JSON.stringify(-0) already says so.
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "object":
      return value === null ? "null" : writeObject(value, ancestors);
    default:
      throw new JcsError(`JCS cannot serialize a ${typeof value}`);
  }
}

function writeObject(value: object, ancestors: Set<object>): string {
  if (ancestors.has(value)) throw new JcsError("JCS cannot serialize a circular structure");
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const items: string[] = [];
      for (let i = 0; i < value.length; i++) {
        const item: unknown = value[i];
        if (item === undefined) throw new JcsError(`JCS cannot serialize undefined at index ${i}`);
        items.push(write(item, ancestors));
      }
      return `[${items.join(",")}]`;
    }
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null) {
      throw new JcsError("JCS serializes only plain objects and arrays");
    }
    const record = value as Record<string, unknown>;
    // Default sort compares UTF-16 code units, which is RFC 8785 §3.2.3's order (not code points).
    const members: string[] = [];
    for (const key of Object.keys(record).sort()) {
      const member = record[key];
      if (member === undefined) continue;
      members.push(`${write(key, ancestors)}:${write(member, ancestors)}`);
    }
    return `{${members.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}
