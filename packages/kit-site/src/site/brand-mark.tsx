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
 * OpenAI, xAI, Moonshot, Zhipu or Windows, so those return null and the caller shows the brand's
 * initial, as `ModelSelectorLogo` does with no children.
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
 * A brand's mark in the text color, sized by its slot (`ModelSelectorLogo` and menu items size
 * their svg), or null when Simple Icons has none. Call it rather than render it, so the null reaches
 * the slot: `<ModelSelectorLogo provider={p}>{brandMark(p)}</ModelSelectorLogo>` then shows the
 * initial.
 */
export function brandMark(name: string, props?: React.ComponentProps<"svg">): React.ReactElement | null {
  const icon = brandIcon(name)
  if (!icon) return null
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d={icon.path} />
    </svg>
  )
}
