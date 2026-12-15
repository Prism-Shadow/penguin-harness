import { stripTerminalSequences } from "@earendil-works/pi-tui";

/**
 * Strip terminal control sequences and dangerous control characters from untrusted text
 * before it reaches the terminal or Markdown parser.
 *
 * Defends against CSI/OSC/DCS/APC/PM/SOS escape injection (both 7-bit ESC and 8-bit C1),
 * two-byte ESC terminal resets / charset switches, carriage-return overwrite spoofing,
 * raw C0/C1 control codes, and Unicode bidirectional override characters.
 */

// 7-bit string-terminated sequences (OSC, DCS, SOS, PM, APC) with BEL or ST terminator (or unterminated to end).
const ESC_STRING_SEQ = /\u001b[\]PX^_][\s\S]*?(?:\u0007|\u001b\\|$)/g;
// 8-bit C1 string-terminated sequences (DCS 0x90, SOS 0x98, OSC 0x9d, PM 0x9e, APC 0x9f).
const C1_STRING_SEQ = /[\u0090\u0098\u009d\u009e\u009f][\s\S]*?(?:\u0007|\u009c|\u001b\\|$)/g;
// 7-bit and 8-bit CSI sequences (ESC [ ... final byte or 0x9b ... final byte).
const CSI_SEQ = /(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]?/g;
// Remaining 2-byte / intermediate ESC sequences (charset designators ESC ( 0, RIS ESC c, DECSC ESC 7, etc.).
const ESC_OTHER_SEQ = /\u001b[ -/]*[0-~]?/g;
// Disallowed C0/C1 control characters excluding \n (0x0a) and \t (0x09).
const UNSAFE_MULTILINE_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
// Disallowed C0/C1 controls for single-line text (including newlines and tabs).
const UNSAFE_SINGLELINE_CONTROLS = /[\u0000-\u001f\u007f-\u009f]+/g;
// Unicode bidirectional override / isolate formatting characters (Trojan Source / visual spoofing).
const BIDI_CONTROLS = /[\u202a-\u202e\u2066-\u2069]/g;

function stripAllEscapes(text: string): string {
  // Fast path: plain text with no ESC, C1, or bidi chars still needs control check below.
  let out = text;
  if (out.includes("\u001b")) {
    out = stripTerminalSequences(out);
    out = out.replace(ESC_STRING_SEQ, "");
    out = out.replace(CSI_SEQ, "");
    out = out.replace(ESC_OTHER_SEQ, "");
  }
  if (/[\u0080-\u009f]/.test(out)) {
    out = out.replace(C1_STRING_SEQ, "");
    out = out.replace(CSI_SEQ, "");
  }
  return out;
}

/**
 * Sanitize untrusted multi-line content (Markdown replies, thinking, tool output, diffs).
 * Normalizes line endings (`\r\n` and `\r` -> `\n`), expands tabs to 2 spaces, strips
 * all terminal escape sequences, C0/C1 controls, and bidi overrides.
 */
export function sanitizeMultiline(text: string): string {
  if (text.length === 0) return "";
  const normalized = stripAllEscapes(text).replace(/\r\n?/g, "\n").replace(/\t/g, "  ");
  return normalized.replace(UNSAFE_MULTILINE_CONTROLS, "").replace(BIDI_CONTROLS, "");
}

/**
 * Sanitize untrusted single-line text (titles, tool summaries, footer metadata, picker labels).
 * Strips all escape sequences and collapses control characters / newlines into single spaces.
 */
export function sanitizeSingleLine(text: string): string {
  if (text.length === 0) return "";
  return stripAllEscapes(text)
    .replace(UNSAFE_SINGLELINE_CONTROLS, " ")
    .replace(BIDI_CONTROLS, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sanitize an array of lines (splitting any embedded newlines cleanly). */
export function sanitizeLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const clean = sanitizeMultiline(line);
    if (clean.includes("\n")) {
      for (const part of clean.split("\n")) out.push(part);
    } else {
      out.push(clean);
    }
  }
  return out;
}
