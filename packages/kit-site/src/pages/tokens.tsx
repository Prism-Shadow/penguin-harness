import { usePrefs } from "../site/prefs"

const COLOR_GROUPS: { title: { zh: string; en: string }; tokens: [string, string?][] }[] = [
  {
    title: { zh: "表面", en: "Surfaces" },
    tokens: [["background", "foreground"], ["card", "card-foreground"], ["popover", "popover-foreground"], ["surface"], ["sidebar", "sidebar-foreground"]],
  },
  {
    title: { zh: "操作", en: "Actions" },
    tokens: [["primary", "primary-foreground"], ["secondary", "secondary-foreground"], ["accent", "accent-foreground"], ["muted", "muted-foreground"], ["destructive", "destructive-foreground"]],
  },
  {
    title: { zh: "品牌与状态", en: "Brand and status" },
    tokens: [["brand", "brand-foreground"], ["brand-ink"], ["success", "success-foreground"], ["warning", "warning-foreground"], ["info", "info-foreground"]],
  },
  {
    title: { zh: "线与焦点", en: "Lines and focus" },
    tokens: [["border"], ["input"], ["ring"], ["selection", "selection-foreground"]],
  },
  {
    title: { zh: "图表", en: "Charts" },
    tokens: [["chart-1"], ["chart-2"], ["chart-3"], ["chart-4"], ["chart-5"]],
  },
]

function Swatch({ name, fg }: { name: string; fg?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="flex h-16 items-end rounded-lg p-2 text-xs font-medium shadow-sm"
        style={{ background: `var(--${name})`, color: fg ? `var(--${fg})` : undefined }}
      >
        {fg ? "Aa 文字" : null}
      </div>
      <code className="text-muted-foreground font-mono text-[11px]">--{name}</code>
    </div>
  )
}

const TYPE = [
  { cls: "font-heading text-4xl font-semibold tracking-tight", label: "Display 36" },
  { cls: "font-heading text-2xl font-semibold tracking-tight", label: "Title 24" },
  { cls: "font-heading text-lg font-semibold", label: "Heading 18" },
  { cls: "text-base", label: "Body 16" },
  { cls: "text-sm", label: "UI 14" },
  { cls: "text-[13px]", label: "Dense 13" },
  { cls: "text-xs text-muted-foreground", label: "Caption 12" },
  { cls: "font-mono text-[13px]", label: "Mono 13" },
]

export function TokensPage() {
  const { lang } = usePrefs()
  const zh = lang === "zh"
  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-10 md:px-6" data-page="tokens">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{zh ? "设计变量" : "Design tokens"}</h1>
      <p className="text-muted-foreground mt-2 max-w-2xl">
        {zh
          ? "名字与 shadcn/ui 完全一致，另加品牌色、状态色和阴影。切换明暗模式即可看到两套取值。"
          : "Names match shadcn/ui exactly, plus brand, status and elevation. Toggle the color mode to see both sets."}
      </p>

      {COLOR_GROUPS.map((g) => (
        <section key={g.title.en} className="mt-10">
          <h2 className="font-heading mb-4 text-lg font-semibold">{g.title[lang]}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {g.tokens.map(([n, fg]) => (
              <Swatch key={n} name={n} fg={fg} />
            ))}
          </div>
        </section>
      ))}

      <section className="mt-12">
        <h2 className="font-heading mb-4 text-lg font-semibold">{zh ? "字体层级" : "Type scale"}</h2>
        <div className="divide-y rounded-xl border">
          {TYPE.map((t) => (
            <div key={t.label} className="flex items-baseline gap-6 px-4 py-3">
              <span className="text-muted-foreground w-24 shrink-0 text-xs">{t.label}</span>
              <span className={t.cls}>
                {zh ? "帝企鹅在冰原上排成一列 Emperor 2026" : "Emperors cross the ice shelf 2026"}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-heading mb-4 text-lg font-semibold">{zh ? "圆角与层级" : "Radius and elevation"}</h2>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          {(["xs", "sm", "md", "lg"] as const).map((s, i) => (
            <div key={s} className="flex flex-col gap-2">
              <div
                className="bg-card h-24"
                style={{ borderRadius: `var(--radius-${["sm", "md", "lg", "xl"][i]})`, boxShadow: `var(--shadow-${s})` }}
              />
              <code className="text-muted-foreground font-mono text-[11px]">
                radius-{["sm", "md", "lg", "xl"][i]} · shadow-{s}
              </code>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
