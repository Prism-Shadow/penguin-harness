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
  ollama: siOllama,
  openrouter: siOpenrouter,
  qwen: siQwen,
}

/** The Simple Icons mark for a brand name, or null when Simple Icons has none. */
export function brandIcon(name: string): SimpleIcon | null {
  return marks[name.trim().toLowerCase()] ?? null
}

/**
 * A brand's mark in the text color, sized by its slot (`ModelSelectorLogo` and buttons size their
 * svg). Renders nothing when there is no mark, so `<ModelSelectorLogo provider={p}><BrandMark
 * name={p} /></ModelSelectorLogo>` falls back to the initial.
 */
export function BrandMark({ name, ...props }: { name: string } & React.ComponentProps<"svg">) {
  const icon = brandIcon(name)
  if (!icon) return null
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d={icon.path} />
    </svg>
  )
}

/** A brand's initial, for a slot with no `ModelSelectorLogo` fallback of its own. */
export function brandInitial(name: string) {
  return name.trim().slice(0, 1).toUpperCase()
}
