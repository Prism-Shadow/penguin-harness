import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface ShimTemplateOptions {
  defaultRoot: string;
  fallbackRuntimeBin: string;
  fallbackCliEntry: string;
  channel: string;
}

/**
 * Generates a minimal zero-dependency POSIX `sh` Command Dispatch bootloader shim (PRFC-0013).
 * Reads `<root>/hmr/active-runtime.env` directly without requiring a pre-installed JS interpreter
 * or JSON parser, stays strictly read-only (Agent-safe), and `exec`s the resolved runtime.
 */
export function renderPosixCommandShim(opts: ShimTemplateOptions): string {
  const sq = (v: string) => `'${v.replaceAll("'", "'\\''")}'`;
  return [
    "#!/bin/sh",
    "# PenguinHarness Minimal Bootloader Command Dispatch Shim (PRFC-0013)",
    "set -eu",
    `PENGUIN_HOME="\${PENGUIN_HOME:-${opts.defaultRoot}}"`,
    'export PENGUIN_HOME',
    `export PENGUIN_BOOT_CHANNEL=${sq(opts.channel)}`,
    'export PENGUIN_BOOT_TIER="command-dispatch"',
    'export PENGUIN_BOOT_MODE="command-dispatch"',
    `RUNTIME_BIN=${sq(opts.fallbackRuntimeBin)}`,
    'ENV_FILE="$PENGUIN_HOME/hmr/active-runtime.env"',
    'if [ -f "$ENV_FILE" ]; then',
    '  # shellcheck disable=SC1090',
    '  . "$ENV_FILE"',
    '  if [ -n "${PENGUIN_ACTIVE_RUNTIME_BIN:-}" ]; then',
    '    RUNTIME_BIN="$PENGUIN_ACTIVE_RUNTIME_BIN"',
    "  fi",
    "fi",
    'if [ ! -x "$RUNTIME_BIN" ]; then',
    '  echo "penguin bootloader: missing runtime binary: $RUNTIME_BIN" >&2',
    "  exit 127",
    "fi",
    `exec "$RUNTIME_BIN" ${sq(opts.fallbackCliEntry)} "$@"`,
    "",
  ].join("\n");
}

/** Generates a Windows `.cmd` Command Dispatch bootloader shim (PRFC-0013). */
export function renderWindowsCmdShim(opts: ShimTemplateOptions): string {
  return [
    "@echo off",
    "setlocal EnableDelayedExpansion",
    `if "%PENGUIN_HOME%"=="" set "PENGUIN_HOME=${opts.defaultRoot}"`,
    `set "PENGUIN_BOOT_CHANNEL=${opts.channel}"`,
    'set "PENGUIN_BOOT_TIER=command-dispatch"',
    'set "PENGUIN_BOOT_MODE=command-dispatch"',
    `set "RUNTIME_BIN=${opts.fallbackRuntimeBin}"`,
    'set "ENV_FILE=%PENGUIN_HOME%\\hmr\\active-runtime.env"',
    'if exist "%ENV_FILE%" (',
    '  for /f "usebackq tokens=1,* delims==" %%A in ("%ENV_FILE%") do (',
    '    if "%%A"=="PENGUIN_ACTIVE_RUNTIME_BIN" set "RUNTIME_BIN=%%~B"',
    "  )",
    ")",
    `"%RUNTIME_BIN%" "${opts.fallbackCliEntry}" %*`,
    "",
  ].join("\r\n");
}

/**
 * PRFC-0013 §3 In-Place Bootloader Replacement:
 * Atomically replaces an OS-facing bootloader entry (minimal -> stronger or rollback) without
 * touching `hmr/harness.json`, `hmr/store/`, `runtimes/`, or any data-root state.
 */
export function replaceBootloaderEntryAtomically(
  targetPath: string,
  content: string | Buffer,
  opts: { executable?: boolean } = {},
): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
  const mode = opts.executable ? 0o755 : 0o644;
  fs.writeFileSync(tmp, content, { mode });
  if (opts.executable && process.platform !== "win32") {
    fs.chmodSync(tmp, 0o755);
  }
  fs.renameSync(tmp, targetPath);
}
