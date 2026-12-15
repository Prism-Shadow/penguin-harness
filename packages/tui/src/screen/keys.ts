import { matchesKey } from "@earendil-works/pi-tui";

/**
 * Normalized key matching across Kitty keyboard protocol, xterm modifyOtherKeys,
 * and legacy terminal escape sequences.
 */

export function isAltEnter(data: string): boolean {
  // Guard against Shift+Enter sequences before checking Alt+Enter.
  if (isShiftEnter(data)) return false;
  return matchesKey(data, "alt+enter") || data === "\x1b\r" || data === "\x1b\n";
}

export function isShiftEnter(data: string): boolean {
  return (
    matchesKey(data, "shift+enter") ||
    data === "\x1b[13;2~" ||
    data === "\x1b[27;2;13~" ||
    data === "\x1b[13;2u"
  );
}

export function isAltUp(data: string): boolean {
  return matchesKey(data, "alt+up") || data === "\x1b\x1b[A" || data === "\x1b\x1bOA";
}

export function isCtrlO(data: string): boolean {
  return matchesKey(data, "ctrl+o");
}

export function isCtrlT(data: string): boolean {
  return matchesKey(data, "ctrl+t");
}

export function isCtrlL(data: string): boolean {
  return matchesKey(data, "ctrl+l");
}

export function isCtrlP(data: string): boolean {
  return matchesKey(data, "ctrl+p");
}

export function isShiftCtrlP(data: string): boolean {
  return matchesKey(data, "shift+ctrl+p");
}

export function isShiftTab(data: string): boolean {
  return matchesKey(data, "shift+tab");
}

export function isCtrlG(data: string): boolean {
  return matchesKey(data, "ctrl+g");
}

export function isCtrlC(data: string): boolean {
  return matchesKey(data, "ctrl+c");
}

export function isCtrlD(data: string): boolean {
  return matchesKey(data, "ctrl+d");
}

export function isEscape(data: string): boolean {
  return matchesKey(data, "escape");
}

export function isHelpKey(data: string): boolean {
  return matchesKey(data, "f1");
}
