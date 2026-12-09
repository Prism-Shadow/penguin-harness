import { Link } from "react-router"

import { usePrefs } from "../site/prefs"

/** The roles of the Typography page's specimen, by the same names. */
const TYPE = [
  { cls: "font-heading text-4xl font-semibold tracking-tight", label: { en: "Display 36", zh: "展示标题 36" } },
  { cls: "font-heading text-2xl font-semibold tracking-tight", label: { en: "Title 24", zh: "页面标题 24" } },
  { cls: "font-heading text-base font-medium", label: { en: "Card heading 16", zh: "卡片标题 16" } },
  { cls: "text-base", label: { en: "Body 16", zh: "正文 16" } },
  { cls: "text-sm", label: { en: "UI 14", zh: "界面文字 14" } },
  { cls: "text-[13px]", label: { en: "Dense UI 13", zh: "紧凑界面 13" } },
  { cls: "text-xs text-muted-foreground", label: { en: "Caption 12", zh: "说明文字 12" } },
  { cls: "font-mono text-[13px]", label: { en: "Code 13", zh: "代码 13" } },
]

/** Radius grows with depth; only floating surfaces cast a shadow (DESIGN.md §Shape, §Elevation). */
const SHAPES = [
  { radius: "sm", ring: false, shadow: null, surface: "card", use: { en: "Kbd, inline code", zh: "按键、行内代码" } },
  { radius: "md", ring: false, shadow: null, surface: "card", use: { en: "Small controls, menu items", zh: "小号控件、菜单项" } },
  { radius: "lg", ring: true, shadow: "md", surface: "popover", use: { en: "Controls, popovers", zh: "控件、弹出层" } },
  { radius: "xl", ring: true, shadow: null, surface: "card", use: { en: "Cards, dialogs", zh: "卡片、对话框" } },
  { radius: "2xl", ring: false, shadow: "lg", surface: "popover", use: { en: "Toasts, code", zh: "Toast、代码块" } },
] as const

export function TokensPage() {
  const { lang } = usePrefs()
  const zh = lang === "zh"
  return (
    // A page of the Design section (src/pages/design-page.tsx gives it its title and actions).
    <div data-page="tokens">
      <p className="text-muted-foreground max-w-2xl text-sm">
        {zh ? "颜色 Token 见" : "Color tokens are in "}
        <Link to="/design/color#palette" className="text-foreground font-medium underline underline-offset-4">
          {zh ? "颜色页的色板" : "the Color palette"}
        </Link>
        {zh ? "。" : "."}
      </p>

      <section className="mt-10">
        <h2 className="font-heading text-lg font-semibold">{zh ? "字体层级" : "Type scale"}</h2>
        <p className="text-muted-foreground mt-1 mb-4 max-w-2xl text-sm">
          {zh ? "英文用 Geist，代码用 Geist Mono，中文用系统字体。" : "Geist for text, Geist Mono for code, the system face for Chinese."}
        </p>
        <div className="divide-y rounded-xl border">
          {TYPE.map((t) => (
            <div key={t.label.en} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-6">
              <span className="text-muted-foreground w-28 shrink-0 text-xs">{t.label[lang]}</span>
              <span className={`${t.cls} text-balance`}>
                {zh ? (
                  "帝企鹅在冰原上排成一列 Emperor 2026"
                ) : (
                  <>
                    Emperors cross the ice shelf <span lang="zh-CN">帝企鹅</span> 2026
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-heading text-lg font-semibold">{zh ? "圆角与层级" : "Radius and elevation"}</h2>
        <p className="text-muted-foreground mt-1 mb-4 max-w-2xl text-sm">
          {zh ? "表面越深，圆角越大；只有浮起的表面才有阴影。" : "Radius grows with depth; only floating surfaces cast a shadow."}
        </p>
        <div className="bg-muted grid grid-cols-2 gap-6 rounded-xl p-5 sm:grid-cols-5">
          {SHAPES.map((s) => (
            <div key={s.radius} className="flex flex-col gap-2">
              <div
                className="h-24"
                style={{
                  background: `var(--${s.surface})`,
                  borderRadius: `var(--radius-${s.radius})`,
                  // The ring (1px of foreground at 10%) and the shadow share box-shadow, so both go here.
                  boxShadow:
                    [s.ring ? "0 0 0 1px color-mix(in oklab, var(--foreground) 10%, transparent)" : "", s.shadow ? `var(--shadow-${s.shadow})` : ""]
                      .filter(Boolean)
                      .join(", ") || undefined,
                }}
              />
              <code className="text-muted-foreground flex flex-col font-mono text-[11px]">
                <span className="text-foreground">radius-{s.radius}</span>
                {s.shadow || s.ring ? <span>{[s.shadow ? `shadow-${s.shadow}` : "", s.ring ? "ring" : ""].filter(Boolean).join(" + ")}</span> : null}
              </code>
              <span className="text-muted-foreground text-xs">{s.use[lang]}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
