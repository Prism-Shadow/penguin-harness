/**
 * The token abbreviation the cost command's tables read (`1234` → `1.2k`). A copy of the CLI
 * face's `humanizeTokens` (packages/server/src/cli/table.ts) — the CLI restack's S07 step
 * moves the renderer into `@prismshadow/penguin-library-cli/table`, and this file's import
 * will point there instead of keeping the copy.
 */

/** Converts a token count to a human-readable abbreviation: 1234->1.2k, 1500000->1.5M, 2e9->2B, <1000 unchanged. */
export function humanizeTokens(n: number): string {
  const abs = Math.abs(n);
  if (abs < 1000) return `${n}`;
  // The unit is picked from the rounded value, not the raw one: 999950 renders as `1000.0` k at
  // one decimal, which has to carry into `1M` rather than print `1000k`.
  if (fitsThousand(n / 1000)) return `${trimZero(n / 1000)}k`;
  if (fitsThousand(n / 1_000_000)) return `${trimZero(n / 1_000_000)}M`;
  return `${trimZero(n / 1_000_000_000)}B`;
}

/** True while the one-decimal rendering of `v` stays under 1000: 999.94 does, 999.95 does not. */
function fitsThousand(v: number): boolean {
  return Math.abs(Number(v.toFixed(1))) < 1000;
}

/** Keeps one decimal place but drops a trailing `.0`. */
function trimZero(v: number): string {
  const s = v.toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}
