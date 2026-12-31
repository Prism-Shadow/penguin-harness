import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/** Steps of ours (tokens.css) that tailwind-merge has to know, or it takes `text-13` for a colour. */
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ["13", "15", "inline-code"], spacing: ["click", "touch", "rim"], radius: ["mark"] } },
})

/** Merges class names; a later Tailwind utility wins over an earlier one. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** A URL as a CSS `url()`, with quotes, backslashes and line breaks escaped. */
export function cssUrl(url: string) {
  return `url("${url.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}")`
}
