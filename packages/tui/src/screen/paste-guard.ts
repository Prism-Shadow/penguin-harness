import { performance } from "node:perf_hooks";
import { decodePrintableKey, matchesKey } from "@earendil-works/pi-tui";
import { isAltEnter, isShiftEnter } from "./keys.js";
import { sanitizeMultiline } from "./sanitize.js";

const PASTE_START = "\x1b[200~";
const DEFAULT_CHAR_INTERVAL_MS = 15;
const DEFAULT_BURST_IDLE_MS = 40;
const DEFAULT_PENDING_ENTER_MS = 25;
const BURST_ASCII_STREAK_THRESHOLD = 3;
const DISABLED_ENV_VALUES = new Set(["0", "false", "off", "no"]);

/** Environment variable that disables unbracketed paste protection when set to `0`/`false`/`off`/`no`. */
export const UNBRACKETED_PASTE_GUARD_ENV = "PENGUIN_TUI_PASTE_GUARD";

/** Check whether unbracketed paste protection is enabled for the given environment. */
export function isUnbracketedPasteGuardEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env[UNBRACKETED_PASTE_GUARD_ENV];
  if (raw === undefined) return true;
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) return true;
  return !DISABLED_ENV_VALUES.has(normalized);
}

/** Return true for recognized single-key Enter/newline escape sequences. */
function isKnownSingleEnterSequence(data: string): boolean {
  return (
    data === "\r" ||
    data === "\n" ||
    isAltEnter(data) ||
    isShiftEnter(data) ||
    matchesKey(data, "enter")
  );
}

/** Return true when `data` is a submit Enter keystroke (excluding single `\n` Ctrl+J, Shift+Enter, Alt+Enter). */
function isSubmitEnterKey(data: string): boolean {
  if (data === "\r") return true;
  if (data === "\n" || isAltEnter(data) || isShiftEnter(data)) return false;
  return matchesKey(data, "enter");
}

/** Return true for a plain or Kitty-encoded Tab keystroke (excluding Shift+Tab). */
function isTabKey(data: string): boolean {
  return data === "\t" || matchesKey(data, "tab");
}

/**
 * Return true when `data` is a multi-character unbracketed chunk containing `\r` or `\n`
 * (never a single keystroke, never a bracketed paste, and never a pure IME commit).
 */
export function isUnbracketedMultilineChunk(data: string): boolean {
  if (data.length <= 1) return false;
  if (data.includes(PASTE_START)) return false;
  if (!data.includes("\r") && !data.includes("\n")) return false;
  return !isKnownSingleEnterSequence(data);
}

function extractPrintableText(data: string): string | null {
  const kitty = decodePrintableKey(data);
  if (kitty !== undefined) return kitty;
  if (data.length === 0) return null;
  for (let i = 0; i < data.length; i += 1) {
    const code = data.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      return null;
    }
  }
  return data;
}

function isPureAsciiPrintable(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return text.length > 0;
}

export type PasteGuardDecision =
  | { readonly kind: "passthrough" }
  | { readonly kind: "paste"; readonly text: string }
  | { readonly kind: "newline" }
  | { readonly kind: "tab" }
  | { readonly kind: "newline-then-input"; readonly data: string }
  | { readonly kind: "defer" }
  | { readonly kind: "ignore" };

export interface UnbracketedPasteGuardOptions {
  /** Optional environment object; defaults to reading live `process.env`. */
  readonly env?: NodeJS.ProcessEnv;
  /**
   * Enable rapid single-character burst detection for terminals whose stdin layer
   * splits unbracketed pastes into single-character events (e.g. `ProcessTerminal`).
   */
  readonly burstEnabled: boolean;
  /** Clock source for deterministic testing (defaults to `performance.now`). */
  readonly now?: () => number;
  readonly charIntervalMs?: number;
  readonly burstIdleMs?: number;
  readonly pendingEnterMs?: number;
  /** Invoked when a briefly held Enter expires without further paste characters arriving. */
  readonly onDeferredEnter: () => void;
}

/**
 * Protects the composer against accidental multiline execution from unbracketed pastes
 * while preserving IME commits, existing bracketed pastes, and single normal keystrokes.
 *
 * Two layers:
 * 1. Chunk guard (always active unless disabled via `PENGUIN_TUI_PASTE_GUARD=0`): converts
 *    multi-character chunks containing `\r` or `\n` into sanitized multiline paste insertions.
 * 2. Burst guard (active on `ProcessTerminal` or when explicitly enabled): detects rapid
 *    character-by-character unbracketed pastes split by `StdinBuffer`, turning embedded `\r`
 *    into newlines without buffering printable or IME characters.
 */
export class UnbracketedPasteGuard {
  private readonly envOverride: NodeJS.ProcessEnv | undefined;
  private readonly burstEnabled: boolean;
  private readonly now: () => number;
  private readonly charIntervalMs: number;
  private readonly burstIdleMs: number;
  private readonly pendingEnterMs: number;
  private readonly onDeferredEnter: () => void;

  private burstActive = false;
  private fastAsciiStreak = 0;
  private lastPrintableAt: number | null = null;
  private lastEventAt: number | null = null;
  private lastWasBurstCr = false;
  private pendingEnterTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: UnbracketedPasteGuardOptions) {
    this.envOverride = options.env;
    this.burstEnabled = options.burstEnabled;
    this.now = options.now ?? (() => performance.now());
    this.charIntervalMs = options.charIntervalMs ?? DEFAULT_CHAR_INTERVAL_MS;
    this.burstIdleMs = options.burstIdleMs ?? DEFAULT_BURST_IDLE_MS;
    this.pendingEnterMs = options.pendingEnterMs ?? DEFAULT_PENDING_ENTER_MS;
    this.onDeferredEnter = options.onDeferredEnter;
  }

  isEnabled(): boolean {
    return isUnbracketedPasteGuardEnabled(this.envOverride ?? process.env);
  }

  /** Return true while a rapid burst or pending-Enter disambiguation window is active. */
  isActive(): boolean {
    if (this.pendingEnterTimer !== null) return true;
    if (!this.burstActive || this.lastEventAt === null) return false;
    return this.now() - this.lastEventAt <= this.burstIdleMs;
  }

  /** Clear burst tracking and cancel any pending deferred-Enter timer. */
  reset(): void {
    this.clearPendingEnter();
    this.burstActive = false;
    this.fastAsciiStreak = 0;
    this.lastPrintableAt = null;
    this.lastEventAt = null;
    this.lastWasBurstCr = false;
  }

  process(data: string): PasteGuardDecision {
    if (!this.isEnabled()) {
      this.reset();
      return { kind: "passthrough" };
    }

    // Layer 1: Multi-character unbracketed chunk with embedded CR/LF.
    if (isUnbracketedMultilineChunk(data)) {
      const hadPendingEnter = this.clearPendingEnter();
      const sanitized = sanitizeMultiline(data);
      const text = hadPendingEnter ? `\n${sanitized}` : sanitized;
      if (this.burstEnabled) {
        const now = this.now();
        this.burstActive = true;
        this.lastEventAt = now;
        this.lastPrintableAt = now;
        this.lastWasBurstCr = false;
      }
      return { kind: "paste", text };
    }

    if (!this.burstEnabled) {
      return { kind: "passthrough" };
    }

    const now = this.now();
    if (
      this.burstActive &&
      this.lastEventAt !== null &&
      now - this.lastEventAt > this.burstIdleMs
    ) {
      this.burstActive = false;
      this.fastAsciiStreak = 0;
      this.lastWasBurstCr = false;
    }

    const submitCr = isSubmitEnterKey(data);
    const plainLf = data === "\n";
    const tabKey = isTabKey(data);
    const printable = extractPrintableText(data);
    const tabbedChunk = data.length > 1 && !data.startsWith("\x1b") && data.includes("\t");

    // Resolve a held Enter immediately when another event arrives within the disambiguation window.
    if (this.pendingEnterTimer !== null) {
      this.clearPendingEnter();
      if (plainLf) {
        // `\r` followed immediately by `\n` (Windows CRLF split by StdinBuffer) -> one newline.
        this.burstActive = true;
        this.lastEventAt = now;
        this.lastWasBurstCr = false;
        return { kind: "newline" };
      }
      if (submitCr) {
        // `\r` followed immediately by `\r` -> blank line inside paste burst.
        this.burstActive = true;
        this.lastEventAt = now;
        this.lastWasBurstCr = true;
        return { kind: "newline-then-input", data: "\n" };
      }
      if (tabKey) {
        // `\r` followed immediately by `\t` -> indented/TSV paste burst, never accept or submit.
        this.burstActive = true;
        this.lastEventAt = now;
        this.lastWasBurstCr = false;
        return { kind: "newline-then-input", data: "\t" };
      }
      if (printable !== null || tabbedChunk) {
        // Text arrived immediately after `\r` -> multiline paste burst, never execute line 1.
        this.burstActive = true;
        this.lastEventAt = now;
        this.lastPrintableAt = now;
        this.lastWasBurstCr = false;
        return { kind: "newline-then-input", data };
      }
      // Control key (Esc, Ctrl+C, Backspace, arrows): drop pending Enter and handle control key.
      this.reset();
      return { kind: "passthrough" };
    }

    if (submitCr) {
      if (this.burstActive) {
        this.lastEventAt = now;
        this.lastWasBurstCr = true;
        return { kind: "newline" };
      }
      if (this.lastPrintableAt !== null && now - this.lastPrintableAt <= this.charIntervalMs) {
        this.lastEventAt = now;
        this.lastWasBurstCr = false;
        this.schedulePendingEnter();
        return { kind: "defer" };
      }
      this.fastAsciiStreak = 0;
      this.lastWasBurstCr = false;
      return { kind: "passthrough" };
    }

    if (plainLf) {
      if (
        this.burstActive &&
        this.lastWasBurstCr &&
        this.lastEventAt !== null &&
        now - this.lastEventAt <= this.charIntervalMs
      ) {
        // Suppress the trailing `\n` of a burst-split `\r\n` pair already converted on `\r`.
        this.lastWasBurstCr = false;
        this.lastEventAt = now;
        return { kind: "ignore" };
      }
      this.lastWasBurstCr = false;
      if (
        this.burstActive ||
        (this.lastPrintableAt !== null && now - this.lastPrintableAt <= this.charIntervalMs)
      ) {
        this.burstActive = true;
        this.lastEventAt = now;
        return { kind: "newline" };
      }
      return { kind: "passthrough" };
    }

    if (tabKey) {
      this.lastWasBurstCr = false;
      if (
        this.burstActive ||
        (this.lastPrintableAt !== null && now - this.lastPrintableAt <= this.charIntervalMs)
      ) {
        this.burstActive = true;
        this.lastEventAt = now;
        return { kind: "tab" };
      }
      this.reset();
      return { kind: "passthrough" };
    }

    if (tabbedChunk) {
      this.burstActive = true;
      this.lastEventAt = now;
      this.lastPrintableAt = now;
      this.lastWasBurstCr = false;
      return { kind: "passthrough" };
    }

    if (printable !== null) {
      this.lastWasBurstCr = false;
      const isFast =
        this.lastPrintableAt !== null && now - this.lastPrintableAt <= this.charIntervalMs;
      if (isPureAsciiPrintable(printable)) {
        this.fastAsciiStreak = isFast ? this.fastAsciiStreak + 1 : 1;
        if (this.fastAsciiStreak >= BURST_ASCII_STREAK_THRESHOLD) {
          this.burstActive = true;
        }
      } else {
        // Non-ASCII / IME input passes straight through without arming ASCII burst state.
        this.fastAsciiStreak = 0;
      }
      this.lastPrintableAt = now;
      this.lastEventAt = now;
      return { kind: "passthrough" };
    }

    // Any non-printable navigation/control key ends an active burst cleanly.
    this.reset();
    return { kind: "passthrough" };
  }

  private schedulePendingEnter(): void {
    this.clearPendingEnter();
    this.pendingEnterTimer = setTimeout(() => {
      this.pendingEnterTimer = null;
      this.fastAsciiStreak = 0;
      this.lastWasBurstCr = false;
      this.onDeferredEnter();
    }, this.pendingEnterMs);
    this.pendingEnterTimer.unref?.();
  }

  private clearPendingEnter(): boolean {
    if (this.pendingEnterTimer === null) return false;
    clearTimeout(this.pendingEnterTimer);
    this.pendingEnterTimer = null;
    return true;
  }
}
