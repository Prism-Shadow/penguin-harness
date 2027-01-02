/**
 * The CLI face's language primitives: the UI language every CLI surface resolves once per
 * invocation, and the API-key masking its listings share. Language comes from the
 * `PENGUIN_LANG` env var (`en` / `zh`), defaulting to English (en) — independent of Project
 * config or CLI options.
 */

/** UI language. */
export type Language = "en" | "zh";

/** Resolve the language from the env var; `zh` matches exactly, everything else falls back to English. */
export function resolveLanguage(): Language {
  const v = (process.env.PENGUIN_LANG ?? "").trim().toLowerCase();
  return v === "zh" ? "zh" : "en";
}

/** Mask an API key: keep only a few trailing characters; return `-` when unconfigured. */
export function maskApiKey(apiKey: string | undefined): string {
  if (!apiKey) return "-";
  // Mask the whole thing when ≤12 chars: `****last4` reveals too much of a short secret (same threshold as the server-side mask).
  if (apiKey.length <= 12) return "***";
  return `****${apiKey.slice(-4)}`;
}
