import * as React from "react"
import { Link } from "react-router"
import { CheckIcon } from "lucide-react"
import { buttonVariants, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from "@prismshadow/penguin-kit"

import { families } from "../site/color-families"
import { PageHero } from "../site/page-hero"
import { usePrefs } from "../site/prefs"

/** Display order on the 11-column grid: neutrals, ink and lines; status and chart; code; then
 *  Emperor gold on a row of its own, so the loudest color never sits beside the near-white tiles. */
const order = ["ice", "ink", "lines", "status", "chart", "code", "brand"]

/** Tokens of one family that hold the same value in the current mode share one swatch (white is
 *  background, card and surface), so the neutrals row shows each distinct value once. */
function groupByValue(tokens: string[], values: Record<string, string>) {
  const groups: { token: string; aliases: string[] }[] = []
  for (const token of tokens) {
    const v = values[token]
    const same = v ? groups.find((g) => values[g.token] === v) : undefined
    if (same) same.aliases.push(token)
    else groups.push({ token, aliases: [] })
  }
  return groups
}

const formats = ["class", "var", "oklch", "hex", "rgb"] as const
type Format = (typeof formats)[number]
const formatLabels: Record<Format, string> = { class: "class", var: "var()", oklch: "oklch", hex: "hex", rgb: "rgb" }

const copy = {
  en: {
    title: "The palette, in every format",
    lead: "Every color token of the kit, live in the current mode, ready to copy as a class name, a CSS variable, oklch, hex or rgb.",
    browse: "Browse colors",
    tokens: "All tokens",
    format: "Format",
    copied: "Copied",
    hint: "Click a swatch to copy it. Components use these names, never a palette class like bg-blue-500.",
  },
  zh: {
    title: "色板，任意格式",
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
            <a href="#colors" className={buttonVariants({ size: "lg" })}>
              {t.browse}
            </a>
            <Link to="/design/tokens" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              {t.tokens}
            </Link>
          </>
        }
      />
      {/* From xl the families pack into an 11-column grid, each as wide as its swatches, so short
          families share a row instead of leaving most of it empty. */}
      <div
        id="colors"
        className="mx-auto grid w-full max-w-[1400px] scroll-mt-20 grid-cols-1 gap-x-3 gap-y-14 px-6 pb-20 xl:grid-cols-11"
      >
        {/* One format for the whole page, set once above the swatches. */}
        <div className="-mb-6 flex flex-wrap items-center justify-between gap-3 xl:col-span-full">
          <p className="text-muted-foreground min-w-0 text-sm text-pretty">{t.hint}</p>
          <Select items={items} value={format} onValueChange={(v) => v && setFormat(v as Format)}>
            <SelectTrigger size="sm" className="w-36" aria-label={t.format}>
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
        {order.map((id) => families.find((f) => f.id === id)!).map((f) => {
          const groups = groupByValue(f.tokens, values)
          return (
          // From xl a family's header and swatches sit on the grid's rows (subgrid), so families
          // that share a row line their swatches up whatever the length of their notes.
          <section
            key={f.id}
            id={f.id}
            aria-labelledby={`${f.id}-title`}
            className={cn(
              "grid min-w-0 scroll-mt-20 content-start gap-y-4 xl:row-span-2 xl:grid-rows-subgrid xl:[grid-column:span_var(--n)/span_var(--n)]",
              f.id === "brand" && "xl:col-start-1"
            )}
            // At least three columns, so a family of one swatch (gold in dark) still has room for its note.
            style={{ "--n": Math.min(Math.max(groups.length, 3), 11) } as React.CSSProperties}
          >
            <div className="min-w-0">
              <h2 id={`${f.id}-title`} className="font-heading text-base font-semibold">
                {f.title[lang]}
              </h2>
              {f.note ? <p className="text-muted-foreground mt-1 text-sm text-pretty">{f.note[lang]}</p> : null}
            </div>
            <div className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-[repeat(var(--n),minmax(0,1fr))]">
              {groups.map(({ token, aliases }) => (
                <Swatch
                  key={token}
                  token={token}
                  aliases={aliases}
                  value={values[token] ?? ""}
                  format={format}
                  onCopied={(text) => setAnnouncement(`${t.copied}: ${text}`)}
                />
              ))}
            </div>
          </section>
          )
        })}
      </div>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  )
}

function Swatch({
  token,
  aliases,
  value,
  format,
  onCopied,
}: {
  token: string
  /** Other tokens of the family with the same value in this mode. */
  aliases: string[]
  value: string
  format: Format
  onCopied: (text: string) => void
}) {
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
      title={[text, ...aliases.map((a) => formatToken(a, value, format))].join("\n")}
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
        {/* One line each, as on ui.shadcn.com: a name that does not fit ends in an ellipsis and the
            swatch's title holds it whole (a name broken at its hyphen read as two names). */}
        <span className="truncate font-mono text-xs">{token}</span>
        {aliases.length ? (
          // The aliases wrap between names, never inside one.
          <span className="text-muted-foreground font-mono text-[11px]">
            {aliases.map((a, i) => (
              <React.Fragment key={a}>
                <span className="inline-block max-w-full truncate align-bottom">
                  {a}
                  {i < aliases.length - 1 ? "," : ""}
                </span>{" "}
              </React.Fragment>
            ))}
          </span>
        ) : null}
        <span className="text-muted-foreground group-hover/swatch:text-foreground truncate font-mono text-[11px]">{text}</span>
      </span>
    </button>
  )
}
