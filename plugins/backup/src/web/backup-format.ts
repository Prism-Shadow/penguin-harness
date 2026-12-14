/**
 * How Backup & move prints what it reads: a size in spaced units, as the Storage page prints it,
 * a duration, the system a backup came from, and the secrets a backup without them leaves to type
 * in again.
 */
import { formatBytes } from "@prismshadow/penguin-web-plugin";
import type { BackupSecretKinds } from "../types";
import { S } from "./strings";

/** A byte count with a space before its unit, as a sentence prints it: `812 B`, `4.9 GB`. */
export function formatSize(bytes: number): string {
  const n = Number.isFinite(bytes) ? Math.max(0, Math.round(bytes)) : 0;
  return formatBytes(n).replace(/^([\d.]+)([KMG]?B)$/, "$1 $2");
}

/** A duration in whole seconds, in words. */
export function formatSeconds(ms: number): string {
  return S.backup.dialog.seconds(Math.max(1, Math.round(ms / 1000)));
}

const SYSTEMS: Readonly<Record<string, string>> = {
  win32: "Windows",
  darwin: "macOS",
  linux: "Linux",
};

/** `macOS (arm64)`, from a backup's `os` and `arch`. */
export function formatSystem(os: string, arch: string): string {
  return `${SYSTEMS[os] ?? os} (${arch})`;
}

/** The kinds of secret that would have to be typed in again, as one list; "" for none. */
export function secretKindsText(kinds: BackupSecretKinds): string {
  const words = S.backup.dialog.secretKinds;
  return (Object.keys(words) as Array<keyof BackupSecretKinds>)
    .filter((kind) => kinds[kind] > 0)
    .map((kind) => words[kind](kinds[kind]))
    .join(S.backup.listJoin);
}

/** The file's name at the end of a path, whichever separator the path uses. */
export function baseName(file: string): string {
  return (
    file
      .split(/[\\/]/)
      .filter((part) => part !== "")
      .at(-1) ?? file
  );
}
