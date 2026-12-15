/**
 * Deterministic color environment defaults for `packages/tui` tests.
 *
 * Prevents shell-level terminal variables (`NO_COLOR`, `FORCE_COLOR`, `TERM=dumb`,
 * `COLORTERM`, `COLORFGBG`, terminal emulator markers) from leaking into color-dependent
 * tests, while letting individual tests explicitly override `process.env` (e.g. via
 * `vi.stubEnv("NO_COLOR", "1")`) or pass custom `env` / `colorDepth` options.
 */
import { afterEach, vi } from "vitest";

const UNSET_COLOR_ENV_KEYS = [
  "NO_COLOR",
  "FORCE_COLOR",
  "COLORTERM",
  "COLORFGBG",
  "TERM_PROGRAM",
  "WT_SESSION",
  "KITTY_WINDOW_ID",
  "WEZTERM_PANE",
  "GHOSTTY_RESOURCES_DIR",
  "ITERM_SESSION_ID",
  "ALACRITTY_WINDOW_ID",
  "WARP_SESSION_ID",
] as const;

export function resetTuiTestColorEnv(): void {
  for (const key of UNSET_COLOR_ENV_KEYS) {
    delete process.env[key];
  }
  process.env.TERM = "xterm-256color";
}

resetTuiTestColorEnv();

afterEach(() => {
  vi.unstubAllEnvs();
  resetTuiTestColorEnv();
});
