import type * as React from "react"
import {
  siAnthropic,
  siApple,
  siBytedance,
  siClaude,
  siDebian,
  siDeepseek,
  siGithub,
  siGoogle,
  siGooglegemini,
  siKimi,
  siLinux,
  siMacos,
  siMeituan,
  siMeta,
  siMinimax,
  siMistralai,
  siModelscope,
  siMoonshotai,
  siNvidia,
  siOllama,
  siOpencode,
  siOpenrouter,
  siQwen,
  siTencenthy,
  siUbuntu,
  siVllm,
  siXiaohongshu,
  siXiaomi,
  siZdotai,
  type SimpleIcon,
} from "simple-icons"

/** What a mark needs of an icon. */
type Mark = Pick<SimpleIcon, "title" | "hex" | "path">

/** From simple-icons 15.22.0; later versions no longer have it. */
const siOpenai: Mark = {
  title: "OpenAI",
  hex: "412991",
  path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
}

/**
 * Vendor and brand marks: model providers, GitHub, operating systems (DESIGN.md §Iconography).
 * Every mark comes from Simple Icons (CC0), OpenAI's from the last version that had it; none is
 * drawn by hand. Simple Icons has no mark for xAI or Windows, so those return null and the caller
 * shows the generic provider glyph, as `ModelSelectorLogo` does with no children. A brand is never
 * drawn as a letter.
 * The Web App's marks (library/model/src/web/brand-mark.tsx) follow the same rules: change both.
 */
const marks: Record<string, Mark> = {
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
  kimi: siKimi,
  moonshot: siMoonshotai,
  "moonshot ai": siMoonshotai,
  "z.ai": siZdotai,
  zhipu: siZdotai,
  智谱: siZdotai,
  minimax: siMinimax,
  modelscope: siModelscope,
  openai: siOpenai,
  opencode: siOpencode,
  vllm: siVllm,
  bytedance: siBytedance,
  meituan: siMeituan,
  nvidia: siNvidia,
  "tencent hy": siTencenthy,
  xiaomi: siXiaomi,
  xiaohongshu: siXiaohongshu,
}

/** The Simple Icons mark for a brand name, or null when Simple Icons has none. */
export function brandIcon(name: string): Mark | null {
  return marks[name.trim().toLowerCase()] ?? null
}

type Rgb = [number, number, number]

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** What a mark stands on at most: the tile of a light popup, and of a dark one. */
const LIGHT_TILE = luminance([241, 241, 241])
const DARK_TILE = luminance([60, 61, 62])

/** The colour, moved toward black or white only as far as 3:1 against the tile asks. */
function against(rgb: Rgb, tile: number): string {
  const ink = tile > 0.5 ? 0 : 255
  for (let step = 0; ; step++) {
    const mixed = rgb.map((c) => Math.round(c + ((ink - c) * step) / 32)) as Rgb
    const [low, high] = [luminance(mixed), tile].sort((a, b) => a - b) as [number, number]
    if (step === 32 || (high + 0.05) / (low + 0.05) >= 3) {
      return `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`
    }
  }
}

const colors = new Map<string, string | null>()

/**
 * The brand's own colour, a shade darker on light or lighter on dark where it would fall under 3:1
 * there (NVIDIA, Qwen); null when it is so dark or so light that it follows the text colour
 * (Anthropic, GitHub, Apple, Ollama).
 */
export function brandColor(icon: Mark): string | null {
  let color = colors.get(icon.hex)
  if (color === undefined) {
    const n = parseInt(icon.hex, 16)
    const rgb: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    const l = luminance(rgb)
    color =
      l < 0.03 || l > 0.8
        ? null
        : `light-dark(${against(rgb, LIGHT_TILE)}, ${against(rgb, DARK_TILE)})`
    colors.set(icon.hex, color)
  }
  return color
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
    <svg viewBox="0 0 24 24" style={{ fill: brandColor(icon) ?? "currentColor" }} aria-hidden {...props}>
      <path d={icon.path} />
    </svg>
  )
}
