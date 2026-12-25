import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";

/** Maximum raw characters inspected per line before sanitizing to bound hostile blobs. */
export const MAX_RAW_TOOL_LINE_CHARS = 65_536;

/** Maximum sanitized characters retained per stored tool output line (keeps 12 KiB lines intact). */
export const MAX_STORED_TOOL_LINE_CHARS = 16_384;

/** Maximum characters inspected for single-line tool headers and target previews. */
export const MAX_TOOL_HEADER_CHARS = 8_192;

export const REDACTED_TOKEN = "[REDACTED]";
export const REDACTED_PEM_BLOCK = "[REDACTED PRIVATE KEY]";

const PEM_BEGIN_RE = /-----BEGIN [A-Z0-9 ]{0,64}PRIVATE KEY-----/i;
const PEM_END_RE = /-----END [A-Z0-9 ]{0,64}PRIVATE KEY-----/i;
const PEM_INLINE_RE =
  /-----BEGIN [A-Z0-9 ]{0,64}PRIVATE KEY-----[^\r\n]*?(?:-----END [A-Z0-9 ]{0,64}PRIVATE KEY-----|$)/gi;

// Single linear pre-filter covering every redaction rule so clean lines skip all passes.
const FAST_SECRET_HINT_RE =
  /(?:KEY|TOKEN|SECRET|PASS|COOKIE|AUTH|BEARER|PRIVATE|sk-|gh[pousr]_|github_pat_|AIza|AKIA|ASIA|xox[baprs]-|hf_|npm_|penguin_|eyJ|:\/\/)/i;

const KNOWN_TOKEN_RE =
  /\b(?:penguin_[A-Za-z0-9_-]{16,}|sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AIza[0-9A-Za-z_-]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{10,}|(?:hf|npm)_[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g;

const AUTH_HEADER_RE =
  /(\b(?:authorization|proxy-authorization|x-api-key|api-key|x-auth-token)["']?[ \t]*:[ \t]*(?:["']?(?:bearer|basic|token)[ \t]+|(?!["']?\b(?:bearer|basic|token)\b(?=[ \t]|["']|$))))(?:(")((?:\\[^\r\n]|[^"\\\r\n])+\\?|\\)(")?|(')([^'\r\n]+)(')?|(\[REDACTED(?: PRIVATE KEY)?\]|[^\s"'`,;}\])\r\n]+))/gi;

const COOKIE_HEADER_RE = /(\b(?:set-cookie|cookie)["']?[ \t]*:[ \t]*["']?)([^"'\r\n]{6,})/gi;

const BEARER_TOKEN_RE = /(\bBearer[ \t]+)(\[REDACTED(?: PRIVATE KEY)?\]|[A-Za-z0-9._~+/=-]{12,})/gi;

const URL_CREDENTIAL_RE = /([a-z][a-z0-9+.-]{1,15}:\/\/[^/\s:@]{0,128}:)([^@\s/]{1,256})(@)/gi;

const QUERY_SECRET_RE =
  /([?&](?:api[-_]?key|access[-_]?token|auth[-_]?token|refresh[-_]?token|token|secret|password|passwd)=)(\[REDACTED(?: PRIVATE KEY)?\]|[^&\s'"`#]{6,})/gi;

const CLI_FLAG_SECRET_RE =
  /((?:^|[ \t])--?(?:(?:api|private|secret|access|signing|encryption|auth|master)[-_]?key|(?:(?:api|auth|access|refresh|bearer|secret|session|github|bot|penguin|id|csrf|oauth|my)[-_]?)?token|(?:(?:client|app|jwt|webhook|session|cookie|my|db)[-_]?)?secret|(?:(?:db|app|user|admin|root|smtp|redis|my)[-_]?)?pass(?:word|wd))(?:=|[ \t]+))(?:(")((?:\\[^\r\n]|[^"\\\r\n])+\\?|\\)(")?|(')([^'\r\n]+)(')?|(\[REDACTED(?: PRIVATE KEY)?\]|[^\s"'`,;}\])\r\n]+))/gi;

// Anchored directly on secret key tokens (no leading wildcard prefix) to guarantee linear-time scans.
const SECRET_ASSIGNMENT_RE =
  /((?<![A-Za-z0-9])(?:(?:API|PRIVATE|SECRET|ACCESS|SIGNING|ENCRYPTION|AUTH|MASTER)[-_]?KEY|(?:(?:API|AUTH|ACCESS|REFRESH|BEARER|SECRET|SESSION|GITHUB|BOT|PENGUIN|ID|CSRF|OAUTH|USER|MY)[-_]?)?TOKEN|(?:(?:CLIENT|APP|JWT|WEBHOOK|SESSION|COOKIE|API|AUTH|SIGNING|MY|USER|DB)[-_]?)?SECRET|(?:(?:DB|APP|USER|ADMIN|ROOT|SMTP|REDIS|POSTGRES|MYSQL|AUTH|MY)[-_]?)?PASS(?:WORD|WD)|SESSION[-_]?COOKIE)["']?[ \t]*(?:=(?![=>])|:(?!:))[ \t]*)(?:(")((?:\\[^\r\n]|[^"\\\r\n])+\\?|\\)(")?|(')([^'\r\n]+)(')?|(\[REDACTED(?: PRIVATE KEY)?\]|[^\s"'`,;}\])\r\n]+))/gi;

const NEGATED_KEY_PREFIX_RE = /(?:^|[^A-Za-z0-9])(?:no|non|not)[-_]$/i;
const FILE_EXT_FOLLOW_RE = /^\.[a-z][a-z0-9]{0,7}(?![A-Za-z0-9_-])/i;
const TS_TYPE_KEYWORD_RE =
  /^(?:string|number|boolean|unknown|any|never|void|object|bigint|symbol|readonly|str|int|float|bool|bytes|char|usize|isize|[ui](?:8|16|32|64|128))$/i;
const PASCAL_TYPE_RE = /^[A-Z][a-zA-Z]*$/;
const TYPE_DECL_PREFIX_RE = /\b(?:const|let|var|private|public|protected|readonly|static)[ \t]+$/;
const TYPE_FOLLOW_RE = /^[ \t]*(?:=(?![=>])|\||&(?![A-Za-z0-9])|\?|\[\])/;
const MASK_PLACEHOLDER_RE = /^(?:[*•]+|[xX]{3,}|\.{3,}|…)$/;
const ENV_REF_RE =
  /^(?:%[A-Za-z_][A-Za-z0-9_]*%|(?:process\.env|import\.meta\.env|Deno\.env|Bun\.env|os\.environ|os\.getenv)(?:\.[A-Za-z_][A-Za-z0-9_]*|\[[^\]\[\s]*\]?|\([^)(\s]*\)?)+)$/;

function isPlaceholderValue(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  if (trimmed === REDACTED_TOKEN || trimmed === REDACTED_PEM_BLOCK) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower === "true" ||
    lower === "false" ||
    lower === "null" ||
    lower === "undefined" ||
    lower === "none" ||
    lower === "nil"
  ) {
    return true;
  }
  if (
    trimmed.startsWith("$") ||
    (trimmed.startsWith("<") && trimmed.endsWith(">")) ||
    (trimmed.startsWith("{{") && trimmed.endsWith("}}"))
  ) {
    return true;
  }
  return MASK_PLACEHOLDER_RE.test(trimmed) || ENV_REF_RE.test(trimmed);
}

function isLikelyPenguinCredential(token: string, offset: number, line: string): boolean {
  const body = token.slice("penguin_".length);
  if (!/[A-Z0-9]/.test(body)) return false;
  // Exact Penguin server key format (`penguin_` + 43 base64url chars) is always masked, even in paths.
  if (body.length === 43) return true;
  const end = offset + token.length;
  return !FILE_EXT_FOLLOW_RE.test(line.slice(end, end + 10));
}

function isUnquotedTypeAnnotation(
  line: string,
  matchStart: number,
  matchEnd: number,
  prefix: string,
  value: string,
): boolean {
  if (!prefix.includes(":") || /["'][ \t]*:[ \t]*$/.test(prefix)) return false;
  if (
    TS_TYPE_KEYWORD_RE.test(value) ||
    PASCAL_TYPE_RE.test(value) ||
    value.includes("<") ||
    value.startsWith("&") ||
    (value.includes("[") && line[matchEnd] === "]")
  ) {
    return true;
  }
  const before = line.slice(Math.max(0, matchStart - 16), matchStart);
  const after = line.slice(matchEnd, matchEnd + 8);
  return TYPE_DECL_PREFIX_RE.test(before) || TYPE_FOLLOW_RE.test(after);
}

function isNegatedKeyPrefix(line: string, offset: number): boolean {
  if (offset < 3) return false;
  return NEGATED_KEY_PREFIX_RE.test(line.slice(Math.max(0, offset - 8), offset));
}

function createQuoteStateTracker(line: string): (quoteIdx: number, quote: string) => boolean {
  let pos = 0;
  let inDouble = false;
  let inSingle = false;

  return (quoteIdx: number, quote: string): boolean => {
    while (pos < quoteIdx) {
      const ch = line.charCodeAt(pos);
      if (inDouble) {
        if (ch === 92 /* \ */) {
          pos += 2;
          continue;
        }
        if (ch === 34 /* " */) inDouble = false;
      } else if (inSingle) {
        if (ch === 39 /* ' */) inSingle = false;
      } else {
        if (ch === 34 /* " */) inDouble = true;
        else if (ch === 39 /* ' */) inSingle = true;
      }
      pos += 1;
    }
    return quote === '"' ? inDouble : inSingle;
  };
}

type SecretPatternKind = "header" | "cli" | "assignment";

function replaceSecretPattern(line: string, pattern: RegExp, kind: SecretPatternKind): string {
  pattern.lastIndex = 0;
  let match = pattern.exec(line);
  if (!match) return line;

  const isClosingQuote = createQuoteStateTracker(line);
  let out = "";
  let cursor = 0;

  while (match) {
    const full = match[0];
    const start = match.index;
    const prefix = match[1] ?? "";
    const dqOpen = match[2];
    const dqVal = match[3];
    const dqClose = match[4];
    const sqOpen = match[5];
    const sqVal = match[6];
    const sqClose = match[7];
    const unquotedVal = match[8];

    const openQuote = dqOpen ?? sqOpen;
    const closeQuote = dqOpen ? dqClose : sqClose;
    const value = dqVal ?? sqVal ?? unquotedVal ?? "";

    if (openQuote && isClosingQuote(start + prefix.length, openQuote)) {
      const nextIndex = start + prefix.length + 1;
      out += line.slice(cursor, nextIndex);
      cursor = nextIndex;
      pattern.lastIndex = nextIndex;
      match = pattern.exec(line);
      continue;
    }

    let skip = false;
    if (kind === "assignment" && isNegatedKeyPrefix(line, start)) {
      skip = true;
    } else if (kind === "cli" && !openQuote && !prefix.endsWith("=") && value.startsWith("-")) {
      skip = true;
    } else if (!openQuote && (value.startsWith("{") || value.startsWith("["))) {
      skip = true;
    } else if (
      kind === "assignment" &&
      !openQuote &&
      isUnquotedTypeAnnotation(line, start, start + full.length, prefix, value)
    ) {
      skip = true;
    } else if (isPlaceholderValue(value)) {
      skip = true;
    }

    out += line.slice(cursor, start);
    if (skip) {
      out += full;
    } else if (openQuote) {
      out += `${prefix}${openQuote}${REDACTED_TOKEN}${closeQuote ?? ""}`;
    } else {
      out += `${prefix}${REDACTED_TOKEN}`;
    }
    cursor = start + full.length;
    match = pattern.exec(line);
  }

  return cursor < line.length ? out + line.slice(cursor) : out;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function sliceSafeUtf16(text: string, maxUnits: number): string {
  if (maxUnits <= 0) return "";
  if (text.length <= maxUnits) return text;
  let end = maxUnits;
  if (isHighSurrogate(text.charCodeAt(end - 1)) && isLowSurrogate(text.charCodeAt(end))) {
    end -= 1;
  }
  return text.slice(0, end);
}

/** Cap a single line to `maxChars` UTF-16 code units without splitting surrogate pairs, appending `…` only when truncated. */
export function boundLineLength(line: string, maxChars = MAX_STORED_TOOL_LINE_CHARS): string {
  const cap = Math.max(1, Math.floor(maxChars));
  if (line.length <= cap) return line;
  if (cap === 1) return "…";
  return `${sliceSafeUtf16(line, cap - 1)}…`;
}

/**
 * Redact secrets from an already-sanitized single line in guaranteed linear time.
 * Callers that accept untrusted text should use `sanitizeAndRedactLine` or `sanitizeAndRedactLines`.
 */
export function redactSanitizedLine(line: string): string {
  if (line.length === 0 || !FAST_SECRET_HINT_RE.test(line)) return line;

  let out = line;
  if (PEM_BEGIN_RE.test(out)) {
    out = out.replace(PEM_INLINE_RE, REDACTED_PEM_BLOCK);
  }
  out = out.replace(KNOWN_TOKEN_RE, (token, offset: number, whole: string) =>
    token.startsWith("penguin_") && !isLikelyPenguinCredential(token, offset, whole)
      ? token
      : REDACTED_TOKEN,
  );
  out = replaceSecretPattern(out, AUTH_HEADER_RE, "header");
  out = out.replace(COOKIE_HEADER_RE, (full, prefix: string, value: string) =>
    isPlaceholderValue(value) ? full : `${prefix}${REDACTED_TOKEN}`,
  );
  out = out.replace(BEARER_TOKEN_RE, (full, prefix: string, value: string) =>
    isPlaceholderValue(value) ? full : `${prefix}${REDACTED_TOKEN}`,
  );
  out = out.replace(URL_CREDENTIAL_RE, (full, prefix: string, pass: string, suffix: string) =>
    isPlaceholderValue(pass) ? full : `${prefix}${REDACTED_TOKEN}${suffix}`,
  );
  out = out.replace(QUERY_SECRET_RE, (full, prefix: string, value: string) =>
    isPlaceholderValue(value) ? full : `${prefix}${REDACTED_TOKEN}`,
  );
  out = replaceSecretPattern(out, CLI_FLAG_SECRET_RE, "cli");
  out = replaceSecretPattern(out, SECRET_ASSIGNMENT_RE, "assignment");
  return out;
}

/**
 * Sanitize untrusted single-line tool metadata (headers, commands, targets), bound length,
 * and redact credentials/tokens before display or highlighting.
 */
export function sanitizeAndRedactSingleLine(
  text: string,
  maxChars = MAX_TOOL_HEADER_CHARS,
): string {
  if (text.length === 0) return "";
  const rawBounded = sliceSafeUtf16(text, MAX_RAW_TOOL_LINE_CHARS);
  const clean = boundLineLength(sanitizeSingleLine(rawBounded), maxChars);
  return redactSanitizedLine(clean);
}

/**
 * Sanitize one untrusted tool output line (collapsing no newlines; splitting handled by caller),
 * bound pathological line length, and redact credentials/tokens.
 */
export function sanitizeAndRedactLine(line: string, maxChars = MAX_STORED_TOOL_LINE_CHARS): string {
  if (line.length === 0) return "";
  const rawBounded = sliceSafeUtf16(line, MAX_RAW_TOOL_LINE_CHARS);
  const clean = boundLineLength(sanitizeMultiline(rawBounded), maxChars);
  return redactSanitizedLine(clean);
}

/**
 * Sanitize and redact an array of untrusted tool output lines (splitting embedded newlines,
 * tracking multi-line/streaming PEM private key blocks, and bounding pathological lines).
 */
export function sanitizeAndRedactLines(
  rawLines: readonly string[],
  maxLineChars = MAX_STORED_TOOL_LINE_CHARS,
): string[] {
  const out: string[] = [];
  let inPemBlock = false;

  const pushSanitizedPart = (part: string): void => {
    const bounded = boundLineLength(part, maxLineChars);
    if (inPemBlock) {
      if (PEM_END_RE.test(bounded)) {
        inPemBlock = false;
      }
      return;
    }
    if (PEM_BEGIN_RE.test(bounded)) {
      const hasEnd = PEM_END_RE.test(bounded);
      out.push(redactSanitizedLine(bounded));
      if (!hasEnd) {
        inPemBlock = true;
      }
      return;
    }
    out.push(redactSanitizedLine(bounded));
  };

  const pushRawSegment = (rawSegment: string): void => {
    const clean = sanitizeMultiline(sliceSafeUtf16(rawSegment, MAX_RAW_TOOL_LINE_CHARS));
    if (clean.includes("\n")) {
      for (const sub of clean.split("\n")) pushSanitizedPart(sub);
    } else {
      pushSanitizedPart(clean);
    }
  };

  for (const rawLine of rawLines) {
    if (rawLine.length === 0) {
      if (!inPemBlock) out.push("");
      continue;
    }
    // Preserve newline splitting even when a raw chunk contains many lines (> MAX_RAW_TOOL_LINE_CHARS).
    if (rawLine.includes("\n") || rawLine.includes("\r")) {
      for (const rawPart of rawLine.split(/\r\n?|\n/)) {
        pushRawSegment(rawPart);
      }
      continue;
    }
    pushRawSegment(rawLine);
  }

  return out;
}
