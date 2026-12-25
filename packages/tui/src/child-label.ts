/**
 * TUI-only child Session display helpers: canonical `session-YYYY-MM-DD-HH-mm-ss-<8hex>` suffix
 * extraction (preserving `shortId` fallback for all other formats) and leading `Caller agent:`
 * preamble stripping for compact live footer summaries.
 */
import { shortId } from "@prismshadow/penguin-cli-runtime/transcript";
import { sanitizeMultiline } from "./screen/sanitize.js";

const CANONICAL_SESSION_ID = /^session-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-([0-9a-f]{8})$/;
const CALLER_AGENT_START = /^caller\s+agent\s*[:：]/i;
const CALLER_AGENT_INLINE_PREFIX =
  /^caller\s+agent\s*[:：]\s*[`"']?[A-Za-z0-9_/@-]+(?:\.[A-Za-z0-9_/@-]+)*[`"']?(?:\s*[.:;](?:\s+|$)|\s*[。：；]\s*|\s*[—–]\s*|\s+-\s+|\s*$)/i;

/**
 * Compact TUI display identifier for a child Session: the 8-hex suffix for genuine canonical
 * `session-YYYY-MM-DD-HH-mm-ss-<8hex>` IDs, falling back to `shortId` for all other formats.
 */
export function childDisplayId(sessionId: string): string {
  const match = CANONICAL_SESSION_ID.exec(sessionId);
  return match?.[1] ?? shortId(sessionId);
}

/**
 * Drops a leading `Caller agent: <id>` sentence or first line from a child's prompt for compact
 * live footer summaries. Returns `undefined` when nothing remains after the preamble.
 */
export function stripCallerAgentPreamble(raw: string): string | undefined {
  const text = sanitizeMultiline(raw).trim();
  if (!text) return undefined;
  if (!CALLER_AGENT_START.test(text)) return text;

  const newlineIdx = text.indexOf("\n");
  const firstLine = newlineIdx === -1 ? text : text.slice(0, newlineIdx);
  const rest = newlineIdx === -1 ? "" : text.slice(newlineIdx + 1).trim();
  const match = CALLER_AGENT_INLINE_PREFIX.exec(firstLine);
  if (match) {
    const afterPrefix = firstLine.slice(match[0].length).trim();
    const combined = afterPrefix && rest ? `${afterPrefix}\n${rest}` : afterPrefix || rest;
    return combined.length > 0 ? combined : undefined;
  }
  return rest.length > 0 ? rest : text;
}
