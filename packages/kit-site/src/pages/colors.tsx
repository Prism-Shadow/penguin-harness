import * as React from "react"
import { Link } from "react-router"
import { CheckIcon } from "lucide-react"
import { buttonVariants, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from "@prismshadow/penguin-kit"

import { PageHero } from "../site/page-hero"
import { usePrefs } from "../site/prefs"

type L = { en: string; zh: string }

/**
 * The kit's palette, laid out like ui.shadcn.com/colors: one row per family, each swatch a token,
 * light to dark. The kit has no numbered scales (components use semantic tokens only, DESIGN.md
 * §Color), so the rows are the tokens themselves, read live from the page in the current mode.
 */
const families: { id: string; title: L; note?: L; tokens: string[] }[] = [
  {
    id: "ice",
    title: { en: "Snow and ice", zh: "雪与冰" },
    note: { en: "Canvas, surfaces and quiet fills. Cool greys on hue 250–258; never a pure grey.", zh: "画布、表面和安静的填充。色相 250–258 的冷灰，从不使用纯灰。" },
    tokens: ["card", "background", "surface", "sidebar", "muted", "secondary", "accent", "sidebar-accent", "highlight"],
  },
  {
    id: "ink",
    title: { en: "Ink", zh: "墨" },
    note: { en: "Text and the one primary action.", zh: "文字和唯一的主操作。" },
    tokens: ["muted-foreground", "foreground", "primary"],
  },
  {
    id: "lines",
    title: { en: "Lines", zh: "线条" },
    note: { en: "Translucent, so they work on any surface.", zh: "半透明，放在任何表面上都成立。" },
    tokens: ["border", "input-fill", "input", "ring"],
  },
  {
    id: "brand",
    title: { en: "Emperor gold", zh: "帝企鹅金" },
    note: { en: "The one warm thing: the brand mark, the active marker and live state. Never a fill behind text.", zh: "唯一的暖色：品牌标记、选中标记和进行中状态。从不作为文字背后的填充。" },
    tokens: ["brand", "brand-ink"],
  },
  {
    id: "status",
    title: { en: "Status", zh: "状态" },
    note: { en: "On an icon, a small badge or a thin bar; never decoration.", zh: "用在图标、小徽章或细条上，从不用于装饰。" },
    tokens: ["success", "info", "warning", "destructive"],
  },
  {
    id: "chart",
    title: { en: "Chart", zh: "图表" },
    note: { en: "Series colors, cool and off the brand and status hues.", zh: "数据系列的颜色，偏冷，避开品牌色和状态色。" },
    tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  },
  {
    id: "code",
    title: { en: "Code", zh: "代码" },
    note: { en: "A code block's well and its syntax colors, each at least 4.5:1 on the well.", zh: "代码块的底色和语法颜色，每种在底色上都至少 4.5:1。" },
    tokens: ["code", "code-highlight", "code-foreground", "code-keyword", "code-string", "code-comment", "code-tag", "code-constant", "code-inserted", "code-deleted", "code-warning"],
  },
]

const formats = ["class", "var", "oklch", "hex", "rgb"] as const
type Format = (typeof formats)[number]
const formatLabels: Record<Format, string> = { class: "class", var: "var()", oklch: "oklch", hex: "hex", rgb: "rgb" }

const copy = {
  en: {
    title: "The Emperor palette, in every format",
    lead: "Every color token of the kit, live in the current mode, ready to copy as a class name, a CSS variable, oklch, hex or rgb.",
    browse: "Browse colors",
    tokens: "All tokens",
    format: "Format",
    copied: "Copied",
    hint: "Click a swatch to copy it. Components use these names, never a palette class like bg-blue-500.",
  },
  zh: {
    title: "帝企鹅色板，任意格式",
    lead: "组件库的每个颜色变量，按当前明暗模式实时读取，可复制为类名、CSS 变量、oklch、hex 或 rgb。",
    browse: "浏览颜色",
    tokens: "全部设计变量",
    format: "格式",
    copied: "已复制",
    hint: "点击色块即可复制。组件只用这些名字，从不用 bg-blue-500 这样的调色板类名。",
  },
}

/** oklch(L C H / a) → linear sRGB → sRGB bytes (Björn Ottosson's matrices). */
function oklchToRgb(value: string): [number, number, number, number] | null {
  const m = value.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?))?\s*\)/)
  if (!m) return null
  const l = Number(m[1]) / (m[2] ? 100 : 1)
  const c = Number(m[3])
  const h = (Number(m[4]) * Math.PI) / 180
  const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1)
  const a = c * Math.cos(h)
  const b = c * Math.sin(h)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
  const enc = (x: number) => {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
    return Math.round(Math.min(1, Math.max(0, v)) * 255)
  }
  return [enc(lin[0]), enc(lin[1]), enc(lin[2]), alpha]
}

function formatToken(token: string, value: string, format: Format) {
  if (format === "class") return `bg-${token}`
  if (format === "var") return `var(--${token})`
  if (format === "oklch") return value
  const rgb = oklchToRgb(value)
  if (!rgb) return value
  const [r, g, b, a] = rgb
  if (format === "rgb") return a < 1 ? `rgb(${r} ${g} ${b} / ${Math.round(a * 100)}%)` : `rgb(${r} ${g} ${b})`
  const hex = (n: number) => n.toString(16).padStart(2, "0")
  return `#${hex(r)}${hex(g)}${hex(b)}${a < 1 ? hex(Math.round(a * 255)) : ""}`
}

/** Reads every token's current value; re-reads when the mode class on <html> changes. */
function useTokenValues() {
  const [values, setValues] = React.useState<Record<string, string>>({})
  React.useEffect(() => {
    const read = () => {
      const cs = getComputedStyle(document.documentElement)
      setValues(Object.fromEntries(families.flatMap((f) => f.tokens).map((t) => [t, cs.getPropertyValue(`--${t}`).trim()])))
    }
    read()
    const mo = new MutationObserver(read)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => mo.disconnect()
  }, [])
  return values
}

export function ColorsPage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const values = useTokenValues()
  const [format, setFormat] = React.useState<Format>("class")
  // One polite live region for the page: a swatch's own "Copied" would be read from inside the
  // button the reader is on, which screen readers do not announce.
  const [announcement, setAnnouncement] = React.useState("")
  const items = formats.map((f) => ({ value: f, label: formatLabels[f] }))
  return (
    <div className="flex flex-1 flex-col" data-page="colors">
      <PageHero
        title={t.title}
        lead={t.lead}
        actions={
          <>
            <a href="#colors" className={buttonVariants()}>
              {t.browse}
            </a>
            <Link to="/tokens" className={buttonVariants({ variant: "secondary" })}>
              {t.tokens}
            </Link>
          </>
        }
      />
      <div id="colors" className="mx-auto flex w-full max-w-[1400px] scroll-mt-20 flex-col gap-14 px-4 pb-20 md:px-6">
        <p className="text-muted-foreground -mb-6 text-sm text-pretty">{t.hint}</p>
        {families.map((f) => (
          <section key={f.id} id={f.id} aria-labelledby={`${f.id}-title`} className="scroll-mt-20">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id={`${f.id}-title`} className="font-heading text-base font-semibold">
                  {f.title[lang]}
                </h2>
                {f.note ? <p className="text-muted-foreground mt-1 text-sm text-pretty">{f.note[lang]}</p> : null}
              </div>
              <Select items={items} value={format} onValueChange={(v) => v && setFormat(v as Format)}>
                <SelectTrigger size="sm" className="w-36" aria-label={`${t.format}: ${f.title[lang]}`}>
                  <span className="text-muted-foreground">{t.format}:</span>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {items.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-11">
              {f.tokens.map((token) => (
                <Swatch
                  key={token}
                  token={token}
                  value={values[token] ?? ""}
                  format={format}
                  onCopied={(text) => setAnnouncement(`${t.copied}: ${text}`)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  )
}

/** A token name or value that may wrap only after a "-" (or a space), never mid-word. */
function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=-)/)
  return (
    <>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {p}
          {i < parts.length - 1 ? <wbr /> : null}
        </React.Fragment>
      ))}
    </>
  )
}

function Swatch({ token, value, format, onCopied }: { token: string; value: string; format: Format; onCopied: (text: string) => void }) {
  const [copied, setCopied] = React.useState(false)
  const text = formatToken(token, value, format)
  return (
    <button
      type="button"
      className="group/swatch focus-visible:ring-ring focus-visible:ring-offset-background flex min-w-0 flex-col gap-2 rounded-xl text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        onCopied(text)
        setTimeout(() => setCopied(false), 1500)
      }}
      title={text}
      data-token={token}
    >
      <span
        className={cn(
          "relative flex aspect-[3/4] w-full items-end justify-end rounded-xl p-2",
          // A translucent token is shown over a checker of the canvas and ink, so its alpha reads.
          (token === "border" || token === "input" || token === "input-fill") &&
            "bg-[repeating-conic-gradient(var(--background)_0_25%,var(--muted)_0_50%)] bg-[length:12px_12px]"
        )}
      >
        <span className="absolute inset-0 rounded-xl" style={{ background: `var(--${token})` }} />
        {/* The hairline sits above the fill, so a swatch the color of the page still has an edge. */}
        <span className="absolute inset-0 rounded-xl shadow-[inset_0_0_0_1px_var(--border)]" />
        {copied ? (
          <span className="bg-background text-foreground relative flex size-6 items-center justify-center rounded-md shadow-sm">
            <CheckIcon className="size-3.5" />
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col px-0.5">
        {/* The page is for reading and copying these names, so they wrap at "-" rather than truncate. */}
        <span className="font-mono text-xs [overflow-wrap:anywhere]">
          <Breakable text={token} />
        </span>
        <span className="text-muted-foreground group-hover/swatch:text-foreground font-mono text-[11px] [overflow-wrap:anywhere]">
          <Breakable text={text} />
        </span>
      </span>
    </button>
  )
}
