import * as React from "react"
import { CheckIcon } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from "@prismshadow/penguin-kit"

import { families } from "../site/color-families"
import { usePrefs } from "../site/prefs"

/** Display order: neutrals, ink and lines; status and chart; code; then the brand gold last, so the
 *  loudest color never sits beside the near-white tiles. */
const order = ["ice", "ink", "lines", "status", "chart", "kind", "code", "brand"]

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
/** "class" is the one label that is a word: the Chinese page names it 类名. */
const formatLabels: Record<"en" | "zh", Record<Format, string>> = {
  en: { class: "class", var: "var()", oklch: "oklch", hex: "hex", rgb: "rgb" },
  zh: { class: "类名", var: "var()", oklch: "oklch", hex: "hex", rgb: "rgb" },
}

/** Translucent tokens, shown over a checker of the canvas and muted so their alpha reads. */
const translucent = new Set(["border", "input", "input-fill", "accent", "accent-pressed", "sidebar-accent", "edge", "edge-soft"])

/** Legacy aliases kept for old code and left off the palette (DESIGN.md: new code uses accent). */
const hidden = new Set(["highlight"])

const copy = {
  en: {
    format: "Format",
    formatLead: "Format:",
    copied: "Copied",
    also: "Also: ",
    hint: ["Click to copy. Use these names, never a class like ", ".", "bg-blue-500"],
  },
  zh: {
    format: "格式",
    formatLead: "格式：",
    copied: "已复制",
    also: "又名：",
    hint: ["点击即可复制。只用这些名字，不用 ", " 这类类名。", "bg-blue-500"],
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

/**
 * A token's color as `oklch(L C H / a)`, whatever its sheet writes (a theme writes hex, `rgb()` and
 * mixes): the browser works it out on a probe.
 */
function oklchOf(token: string, probe: HTMLElement) {
  probe.style.color = `oklch(from var(--${token}) l c h / alpha)`
  const figures = getComputedStyle(probe).color.match(/none|[\d.]+(?:e-?\d+)?/g)?.map((n) => (n === "none" ? 0 : Number(n)))
  if (!figures || figures.length < 3) return ""
  const [l, c, h, a = 1] = figures
  const gray = c < 0.0005
  const figure = (n: number, digits: number) => String(Number(n.toFixed(digits)))
  return `oklch(${figure(l, 3)} ${gray ? 0 : figure(c, 3)} ${gray ? 0 : figure(h, 1)}${a < 1 ? ` / ${figure(a, 3)}` : ""})`
}

/** Reads every token's current value; re-reads when the mode or the look on <html> changes. */
function useTokenValues() {
  const [values, setValues] = React.useState<Record<string, string>>({})
  React.useEffect(() => {
    const read = () => {
      const probe = document.body.appendChild(document.createElement("span"))
      setValues(Object.fromEntries(families.flatMap((f) => f.tokens).map((t) => [t, oklchOf(t, probe)])))
      probe.remove()
    }
    read()
    const mo = new MutationObserver(read)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] })
    return () => mo.disconnect()
  }, [])
  return values
}

/**
 * The palette on the Design section's Color page (under DESIGN.md §Color, through the include
 * src/design/examples/color/_end.mdx): every color token by family, live in the current mode, as
 * swatches that copy themselves in the chosen format. The swatches fill the page's column, so a
 * family wraps to as many rows as it needs.
 */
export function Palette() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const values = useTokenValues()
  const [format, setFormat] = React.useState<Format>("class")
  // One polite live region for the palette: a swatch's own "Copied" would be read from inside the
  // button the reader is on, which screen readers do not announce.
  const [announcement, setAnnouncement] = React.useState("")
  const items = formats.map((f) => ({ value: f, label: formatLabels[lang][f] }))
  return (
    <div className="not-prose my-6 flex flex-col gap-10" data-palette>
      {/* One format for the whole palette, set once above the swatches. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground min-w-0 flex-1 basis-60 text-sm text-pretty">{t.hint[0]}
          <code className="font-mono text-[0.9em]">{t.hint[2]}</code>
          {t.hint[1]}</p>
        <Select items={items} value={format} onValueChange={(v) => v && setFormat(v as Format)}>
          <SelectTrigger size="sm" className="w-36" aria-label={t.format}>
            {/* A full-width colon carries its own space, so it drops the trigger's gap. */}
            <span className={cn("text-muted-foreground", t.formatLead.endsWith("：") && "-me-1.5")}>{t.formatLead}</span>
            <SelectValue />
          </SelectTrigger>
          {/* The trigger leads with a label, so the popup hangs under the trigger's edges instead of
              lining its selected item up over the value (which shifted it by the label's width). */}
          <SelectContent alignItemWithTrigger={false}>
            {items.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {order.map((id) => families.find((f) => f.id === id)!).map((f) => (
        <section key={f.id} id={f.id} aria-labelledby={`${f.id}-title`} className="flex min-w-0 scroll-mt-20 flex-col gap-4">
          <div className="min-w-0">
            <h3 id={`${f.id}-title`} className="font-heading text-base font-semibold">
              {f.title[lang]}
            </h3>
            {f.note ? <p className="text-muted-foreground mt-1 text-sm leading-normal text-pretty">{f.note[lang]}</p> : null}
          </div>
          {/* A row per swatch on a phone, so a name never breaks; five a row from 640px. */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 sm:gap-x-3 sm:gap-y-5">
            {groupByValue(f.tokens, values).map(({ token, aliases }) => (
              <Swatch
                key={token}
                token={token}
                aliases={aliases.filter((a) => !hidden.has(a))}
                also={t.also}
                value={values[token] ?? ""}
                format={format}
                onCopied={(text) => setAnnouncement(`${t.copied}${lang === "zh" ? "：" : ": "}${text}`)}
              />
            ))}
          </div>
        </section>
      ))}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  )
}

function Swatch({
  token,
  aliases,
  also,
  value,
  format,
  onCopied,
}: {
  token: string
  /** Other tokens of the family with the same value in this mode. */
  aliases: string[]
  /** "Also: " in the page language, before the aliases. */
  also: string
  value: string
  format: Format
  onCopied: (text: string) => void
}) {
  const [copied, setCopied] = React.useState(false)
  const text = formatToken(token, value, format)
  return (
    <button
      type="button"
      className="group/swatch focus-visible:ring-ring focus-visible:ring-offset-background flex min-w-0 items-center gap-3 rounded-xl text-left sm:flex-col sm:items-stretch sm:gap-2 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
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
          "relative flex size-10 shrink-0 items-end justify-end rounded-lg p-2 sm:aspect-[2/1] sm:size-auto sm:w-full sm:rounded-xl",
          // A translucent token is shown over a checker of the canvas and ink, so its alpha reads.
          translucent.has(token) &&
            "bg-[repeating-conic-gradient(var(--background)_0_25%,var(--muted)_0_50%)] bg-[length:12px_12px]"
        )}
      >
        <span className="absolute inset-0 rounded-[inherit]" style={{ background: `var(--${token})` }} />
        {/* The hairline sits above the fill, so a swatch the color of the page still has an edge. */}
        <span className="absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--border)]" />
        {copied ? (
          <span className="bg-background text-foreground relative flex size-6 items-center justify-center rounded-md shadow-sm">
            <CheckIcon className="size-3.5" />
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col px-0.5">
        {/* A name never breaks, not even at a hyphen: the columns fit the long names, and the
            rare longer one ends in an ellipsis, its full name in the swatch's tooltip. */}
        <span className="truncate font-mono text-xs">{token}</span>
        {aliases.length ? (
          // The aliases wrap between names, never inside one.
          <span className="text-muted-foreground font-mono text-[11px]">
            <span className="font-sans text-xs">{also}</span>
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
