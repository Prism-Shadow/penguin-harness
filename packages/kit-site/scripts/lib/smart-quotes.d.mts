/** Types for smart-quotes.mjs, as vite.config.ts uses it. */
export function hasCjk(text: string): boolean
export function smartQuotes(text: string, prev?: string): string
export function smartQuotesMarkdown(md: string): string
export function smartQuotesFrontmatter(yaml: string): string
