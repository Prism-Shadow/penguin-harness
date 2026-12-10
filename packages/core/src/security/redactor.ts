/**
 * Unified redactor for CodeMode outputs, error messages, diagnostics, sidecar traces,
 * and agent export bundles.
 *
 * Single source of truth for PRFC-0044 §4.7 redaction rules:
 * - Vault secret values (raw, URL-encoded, JSON-escaped, base64; longest-first)
 * - Bearer / Basic authorization headers, named secret assignments, provider key prefixes,
 *   URL user:pass credentials, PEM blocks
 * - CodeMode lease tokens (`cml_...`, `cml_rec_...`)
 * - Host absolute paths (POSIX & Windows)
 * - QuickJS-WASM / Node internal stack frames (preserving `<codemode>` frames)
 * - Circular reference protection and strict UTF-8 byte caps without lone surrogates
 */

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface RedactorOptions {
  vault?: Record<string, string>;
  vaultPlaceholder?: (key: string) => string;
  hostPaths?: string[];
  keep?: string[];
}

export interface RedactJsonResult {
  value: JsonValue;
  truncated: boolean;
  originalBytes: number;
}

export interface RedactStringResult {
  text: string;
  truncated: boolean;
  originalBytes: number;
}

export interface Redactor {
  redactText(text: string): string;
  redactStack(text: string): string;
  redactJson(value: JsonValue, maxBytes: number): RedactJsonResult;
  redactStringWithCap(text: string, maxBytes: number): RedactStringResult;
}

interface LiteralReplacement {
  needle: string;
  replacement: string;
}

const DEFAULT_VAULT_PLACEHOLDER = (key: string): string => `<VAULT:${key}>`;

function buildVaultReplacements(
  vault: Record<string, string> | undefined,
  placeholderFn: (key: string) => string,
  keepSet: ReadonlySet<string>,
): LiteralReplacement[] {
  if (!vault) return [];
  const byNeedle = new Map<string, string>();

  for (const [key, rawValue] of Object.entries(vault)) {
    if (typeof rawValue !== "string" || rawValue.length === 0) continue;
    const placeholder = placeholderFn(key);
    const jsonEscaped = JSON.stringify(rawValue).slice(1, -1);
    const urlEncoded = encodeURIComponent(rawValue);
    const b64 = Buffer.from(rawValue, "utf8").toString("base64");
    const b64NoPad = b64.replace(/=+$/g, "");

    const variants = [rawValue, urlEncoded, jsonEscaped, b64];
    if (b64NoPad.length >= 6) {
      variants.push(b64NoPad);
    }

    for (const variant of variants) {
      if (!variant || keepSet.has(variant)) continue;
      if (!byNeedle.has(variant)) {
        byNeedle.set(variant, placeholder);
      }
    }
  }

  return [...byNeedle.entries()]
    .map(([needle, replacement]) => ({ needle, replacement }))
    .sort((a, b) => b.needle.length - a.needle.length || (a.needle < b.needle ? -1 : 1));
}

function buildHostPathReplacements(
  hostPaths: readonly string[] | undefined,
  keepSet: ReadonlySet<string>,
): LiteralReplacement[] {
  if (!hostPaths || hostPaths.length === 0) return [];
  const byNeedle = new Map<string, string>();

  for (const raw of hostPaths) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().replace(/[\\/]+$/g, "");
    if (trimmed.length < 2) continue;
    const posix = trimmed.replace(/\\/g, "/");
    const win = trimmed.replace(/\//g, "\\");
    const winJson = win.replace(/\\/g, "\\\\");
    const fileUrlPosix = posix.startsWith("/") ? `file://${posix}` : `file:///${posix}`;

    for (const variant of [fileUrlPosix, winJson, win, posix]) {
      if (!variant || keepSet.has(variant)) continue;
      byNeedle.set(variant, "<host_path>");
    }
  }

  return [...byNeedle.entries()]
    .map(([needle, replacement]) => ({ needle, replacement }))
    .sort((a, b) => b.needle.length - a.needle.length || (a.needle < b.needle ? -1 : 1));
}

/**
 * Truncate a UTF-8 string so its encoded byte length does not exceed `maxBytes`,
 * never splitting a UTF-16 surrogate pair or multi-byte UTF-8 sequence.
 */
export function sliceUtf8ByBytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || text.length === 0) return "";
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;

  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (Buffer.byteLength(text.slice(0, mid), "utf8") <= maxBytes) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }

  // Avoid leaving a trailing high surrogate (0xD800..0xDBFF)
  if (low > 0) {
    const code = text.charCodeAt(low - 1);
    if (code >= 0xd800 && code <= 0xdbff) {
      low -= 1;
    }
  }

  return text.slice(0, low);
}

const PEM_PATTERN = /-----BEGIN [A-Z0-9 _-]+-----[\s\S]*?-----END [A-Z0-9 _-]+-----/g;
const LEASE_REC_PATTERN = /\bcml_rec_[A-Za-z0-9_-]+\b/g;
const LEASE_PATTERN = /\bcml_[A-Za-z0-9_-]+\b/g;
const AUTH_HEADER_PATTERN = /(Authorization\s*[:=]\s*(?:Bearer|Basic)\s+)[^\s"',;}\]\r\n]+/gi;
const BEARER_TOKEN_PATTERN = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}\b/g;
const BASIC_TOKEN_PATTERN = /\b(Basic\s+)[A-Za-z0-9+/=]{8,}\b/g;
const URL_CREDENTIALS_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@"'`]+(?::[^/\s@"'`]*)?)@/gi;
const PROVIDER_KEY_PATTERNS: readonly RegExp[] = [
  /\bsk-(?:proj-|ant-[a-z0-9-]+-)?[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{8,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/g,
  /\bAIza[0-9A-Za-z_-]{16,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{12,20}\b/g,
];
const NAMED_SECRET_ASSIGNMENT_PATTERN =
  /((?:["']?(?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|secret|token|password|passwd)["']?\s*[:=]\s*))(?:(["'])([^"'\r\n]+)\2|([^\s"',;}\]\r\n]+))/gi;

const GENERIC_HOST_PATH_PATTERNS: readonly RegExp[] = [
  /\bfile:\/\/\/(?:[A-Za-z]:\/|Users\/|home\/|var\/|tmp\/|opt\/|etc\/|private\/)[^\s"'):]+/g,
  /(?<![A-Za-z0-9_])(?:[A-Za-z]:\\(?:Users|Windows|Program Files|Temp|tmp|orca|home|var|opt)[^\s"'):]*)/g,
  /(?<![A-Za-z0-9_])(?:[A-Za-z]:\/(?:Users|Windows|Program Files|Temp|tmp|orca|home|var|opt)[^\s"'):]*)/g,
  /(?<![A-Za-z0-9_/.])\/(?:Users|home|var\/folders|private\/var|private\/tmp|tmp)\/[^\s"'):]+/g,
];

const INTERNAL_STACK_LINE_PATTERN =
  /^\s*at\s+(?:.*\b(?:node:internal|node:worker_threads|quickjs|emscripten|wasm-function)\b|.*[/\\](?:worker\.m?js|worker\.ts|quickjs[^/\\]*\.js|pool\.ts|executor\.ts):\d+)/i;

const CODEMODE_FRAME_PATTERN = /<codemode>(?::\d+(?::\d+)?)?/;

export function createRedactor(opts?: RedactorOptions): Redactor {
  const keepList = [
    ...new Set((opts?.keep ?? []).filter((s) => typeof s === "string" && s.length > 0)),
  ].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  const keepSet = new Set(keepList);
  const placeholderFn = opts?.vaultPlaceholder ?? DEFAULT_VAULT_PLACEHOLDER;
  const vaultReplacements = buildVaultReplacements(opts?.vault, placeholderFn, keepSet);
  const hostPathReplacements = buildHostPathReplacements(opts?.hostPaths, keepSet);

  function redactText(text: string): string {
    if (typeof text !== "string" || text.length === 0) return "";

    let working = text;

    // 1. Shield `keep` correlation IDs with non-matching sentinels.
    const activeSentinels: Array<{ sentinel: string; original: string }> = [];
    for (let i = 0; i < keepList.length; i++) {
      const token = keepList[i]!;
      if (working.includes(token)) {
        const sentinel = `\u0000__PENGUIN_KEEP_${i}__\u0000`;
        working = working.split(token).join(sentinel);
        activeSentinels.push({ sentinel, original: token });
      }
    }

    // 2. Replace vault secrets (raw, URL-encoded, JSON-escaped, base64) longest-first.
    for (const { needle, replacement } of vaultReplacements) {
      if (working.includes(needle)) {
        working = working.split(needle).join(replacement);
      }
    }

    // 3. Replace PEM blocks and CodeMode lease tokens.
    working = working.replace(PEM_PATTERN, "[REDACTED_PEM]");
    working = working.replace(LEASE_REC_PATTERN, "[REDACTED_LEASE]");
    working = working.replace(LEASE_PATTERN, "[REDACTED_LEASE]");

    // 4. Replace Authorization headers, URL credentials, provider key prefixes, and named secrets.
    working = working.replace(AUTH_HEADER_PATTERN, "$1[REDACTED]");
    working = working.replace(BEARER_TOKEN_PATTERN, "$1[REDACTED]");
    working = working.replace(BASIC_TOKEN_PATTERN, "$1[REDACTED]");
    working = working.replace(URL_CREDENTIALS_PATTERN, "$1[REDACTED]@");
    for (const pattern of PROVIDER_KEY_PATTERNS) {
      working = working.replace(pattern, "[REDACTED_KEY]");
    }
    working = working.replace(
      NAMED_SECRET_ASSIGNMENT_PATTERN,
      (_match, prefix: string, quote: string | undefined) =>
        quote ? `${prefix}${quote}[REDACTED]${quote}` : `${prefix}[REDACTED]`,
    );

    // 5. Replace explicit and generic host paths.
    for (const { needle, replacement } of hostPathReplacements) {
      if (working.includes(needle)) {
        working = working.split(needle).join(replacement);
      }
    }
    for (const pattern of GENERIC_HOST_PATH_PATTERNS) {
      working = working.replace(pattern, "<host_path>");
    }

    // 6. Restore `keep` correlation IDs.
    for (const { sentinel, original } of activeSentinels) {
      working = working.split(sentinel).join(original);
    }

    return working;
  }

  function redactStack(text: string): string {
    if (typeof text !== "string" || text.length === 0) return "";
    const normalized = text.replace(/\r\n/g, "\n");
    const lines = normalized.split("\n");
    const kept: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      if (CODEMODE_FRAME_PATTERN.test(line)) {
        kept.push(redactText(line));
        continue;
      }

      if (/^\s*at\s+/.test(line)) {
        if (INTERNAL_STACK_LINE_PATTERN.test(line)) {
          continue;
        }
        // Any remaining host file frame that does not reference <codemode> is stripped.
        if (/(?:file:\/\/|[A-Za-z]:[/\\]|\/[^:\s]+:\d+)/.test(line)) {
          continue;
        }
        kept.push(redactText(line));
        continue;
      }

      kept.push(redactText(line));
    }

    return kept.join("\n");
  }

  function redactStringWithCap(text: string, maxBytes: number): RedactStringResult {
    const redacted = redactText(text);
    const originalBytes = Buffer.byteLength(redacted, "utf8");
    if (maxBytes <= 0) {
      return { text: "", truncated: originalBytes > 0, originalBytes };
    }
    if (originalBytes <= maxBytes) {
      return { text: redacted, truncated: false, originalBytes };
    }
    return {
      text: sliceUtf8ByBytes(redacted, maxBytes),
      truncated: true,
      originalBytes,
    };
  }

  function sanitizeJsonNode(node: unknown, seen: WeakSet<object>): JsonValue {
    if (node === null || node === undefined) return null;
    if (typeof node === "boolean") return node;
    if (typeof node === "number") return Number.isFinite(node) ? node : null;
    if (typeof node === "string") return redactText(node);
    if (typeof node !== "object") return redactText(String(node));

    if (seen.has(node)) {
      return "[Circular]";
    }
    seen.add(node);
    try {
      if (Array.isArray(node)) {
        return node.map((item) => sanitizeJsonNode(item, seen));
      }
      const out: { [key: string]: JsonValue } = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
        // If a property name Indicates a named secret and its value is a string, redact value.
        const redactedKey = redactText(k);
        const redactedVal: JsonValue =
          typeof v === "string" &&
          /^(?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|secret|token|password|passwd)$/i.test(
            k,
          ) &&
          !keepSet.has(v)
            ? "[REDACTED]"
            : sanitizeJsonNode(v, seen);
        Object.defineProperty(out, redactedKey, {
          value: redactedVal,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      return out;
    } finally {
      seen.delete(node);
    }
  }

  function redactJson(value: JsonValue, maxBytes: number): RedactJsonResult {
    const sanitized = sanitizeJsonNode(value, new WeakSet<object>());
    const serialized = JSON.stringify(sanitized);
    const originalBytes = Buffer.byteLength(serialized, "utf8");

    if (maxBytes <= 0) {
      return { value: null, truncated: true, originalBytes };
    }
    if (originalBytes <= maxBytes) {
      return { value: sanitized, truncated: false, originalBytes };
    }

    // If it's a string, truncate the string content so the JSON string literal fits maxBytes.
    if (typeof sanitized === "string") {
      let low = 0;
      let high = sanitized.length;
      while (low < high) {
        const mid = (low + high + 1) >> 1;
        const candidate = sliceUtf8ByBytes(sanitized, mid);
        if (Buffer.byteLength(JSON.stringify(candidate), "utf8") <= maxBytes) {
          low = Buffer.byteLength(candidate, "utf8");
          if (candidate.length === mid) {
            low = mid;
          } else {
            high = mid - 1;
          }
        } else {
          high = mid - 1;
        }
      }
      // Binary search directly on character index for JSON-encoded byte budget
      let cLow = 0;
      let cHigh = sanitized.length;
      while (cLow < cHigh) {
        const mid = (cLow + cHigh + 1) >> 1;
        let sub = sanitized.slice(0, mid);
        if (sub.length > 0) {
          const code = sub.charCodeAt(sub.length - 1);
          if (code >= 0xd800 && code <= 0xdbff) sub = sub.slice(0, -1);
        }
        if (Buffer.byteLength(JSON.stringify(sub), "utf8") <= maxBytes) {
          cLow = mid;
        } else {
          cHigh = mid - 1;
        }
      }
      let finalStr = sanitized.slice(0, cLow);
      if (finalStr.length > 0) {
        const code = finalStr.charCodeAt(finalStr.length - 1);
        if (code >= 0xd800 && code <= 0xdbff) finalStr = finalStr.slice(0, -1);
      }
      if (Buffer.byteLength(JSON.stringify(finalStr), "utf8") <= maxBytes) {
        return { value: finalStr, truncated: true, originalBytes };
      }
      return { value: null, truncated: true, originalBytes };
    }

    // For arrays/objects exceeding maxBytes, build a valid JSON preview envelope if it fits.
    const envelopeOverhead = Buffer.byteLength(
      JSON.stringify({ _truncated: true, preview: "" }),
      "utf8",
    );
    if (maxBytes > envelopeOverhead + 4) {
      const budget = maxBytes - envelopeOverhead;
      let cLow = 0;
      let cHigh = Math.min(serialized.length, budget);
      while (cLow < cHigh) {
        const mid = (cLow + cHigh + 1) >> 1;
        let sub = serialized.slice(0, mid);
        if (sub.length > 0) {
          const code = sub.charCodeAt(sub.length - 1);
          if (code >= 0xd800 && code <= 0xdbff) sub = sub.slice(0, -1);
        }
        const env = { _truncated: true, preview: sub };
        if (Buffer.byteLength(JSON.stringify(env), "utf8") <= maxBytes) {
          cLow = mid;
        } else {
          cHigh = mid - 1;
        }
      }
      let preview = serialized.slice(0, cLow);
      if (preview.length > 0) {
        const code = preview.charCodeAt(preview.length - 1);
        if (code >= 0xd800 && code <= 0xdbff) preview = preview.slice(0, -1);
      }
      const candidate: JsonValue = { _truncated: true, preview };
      if (Buffer.byteLength(JSON.stringify(candidate), "utf8") <= maxBytes) {
        return { value: candidate, truncated: true, originalBytes };
      }
    }

    return { value: null, truncated: true, originalBytes };
  }

  return {
    redactText,
    redactStack,
    redactJson,
    redactStringWithCap,
  };
}
