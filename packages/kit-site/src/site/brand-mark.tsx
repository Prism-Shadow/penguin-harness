import type * as React from "react"
import {
  siAnthropic,
  siApple,
  siClaude,
  siDebian,
  siDeepseek,
  siGithub,
  siGoogle,
  siGooglegemini,
  siLinux,
  siMacos,
  siMeta,
  siMistralai,
  siOllama,
  siOpenrouter,
  siQwen,
  siUbuntu,
  type SimpleIcon,
} from "simple-icons"

/**
 * Vendor and brand marks: model providers, GitHub, operating systems (DESIGN.md §Iconography).
 * Every mark comes from Simple Icons (CC0); none is drawn by hand. Simple Icons has no mark for
 * OpenAI, xAI, Moonshot, Zhipu or Windows, so those return null and the caller shows the generic
 * provider glyph, as `ModelSelectorLogo` does with no children. A brand is never drawn as a letter.
 */
const marks: Record<string, SimpleIcon> = {
  anthropic: siAnthropic,
  claude: siClaude,
  google: siGoogle,
  gemini: siGooglegemini,
  "google gemini": siGooglegemini,
  github: siGithub,
  apple: siApple,
  macos: siMacos,
  linux: siLinux,
  ubuntu: siUbuntu,
  debian: siDebian,
  meta: siMeta,
  mistral: siMistralai,
  "mistral ai": siMistralai,
  deepseek: siDeepseek,
  深度求索: siDeepseek,
  ollama: siOllama,
  openrouter: siOpenrouter,
  qwen: siQwen,
}

/** The Simple Icons mark for a brand name, or null when Simple Icons has none. */
export function brandIcon(name: string): SimpleIcon | null {
  return marks[name.trim().toLowerCase()] ?? null
}

/**
 * The brand's own colour from Simple Icons, or null when it is so dark or so light that it would
 * vanish on one of the two themes (Anthropic, GitHub, Apple, Ollama): those follow the text colour.
 */
export function brandColor(icon: SimpleIcon): string | null {
  const n = parseInt(icon.hex, 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return l < 0.03 || l > 0.8 ? null : `#${icon.hex}`
}

/**
 * A brand's mark in the brand's colour (or the text colour, see `brandColor`), sized by its slot (`ModelSelectorLogo` and menu items size
 * their svg), or null when Simple Icons has none. Call it rather than render it, so the null reaches
 * the slot: `<ModelSelectorLogo provider={p}>{brandMark(p)}</ModelSelectorLogo>` then shows the
 * box glyph.
 */
export function brandMark(name: string, props?: React.ComponentProps<"svg">): React.ReactElement | null {
  const icon = brandIcon(name)
  if (!icon) return null
  return (
    <svg viewBox="0 0 24 24" fill={brandColor(icon) ?? "currentColor"} aria-hidden {...props}>
      <path d={icon.path} />
    </svg>
  )
}
