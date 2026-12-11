/** Types for demo-i18n.mjs, as vite.config.ts uses it. */
export interface TranslateOptions {
  /** Leave `export const` strings in English (a chart's index entry). */
  skipExports?: boolean
  /** Swap the "en-US" passed to toLocaleDateString and friends for this locale. */
  dateLocale?: string
}
export function translateSource(source: string, map: Record<string, string>, fileName?: string, opts?: TranslateOptions): string
export function scopedKey(fileName: string, key: string): string
