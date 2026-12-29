import * as React from "react"
import { Link } from "react-router"
import { CopyButton } from "@prismshadow/penguin-kit"

import { FullRules } from "../site/full-rules"
import { usePrefs } from "../site/prefs"
import { facesText } from "../site/sizes"

type L = { en: string; zh: string }

/** The roles of the Typography page's specimen, each with the classes that set it and the same product copy. */
const TYPE: { cls: string; label: L; sample: L }[] = [
  { cls: "text-4xl font-semibold tracking-tight", label: { en: "Display", zh: "展示标题" }, sample: { en: "Agents at work", zh: "Agent 正在工作" } },
  { cls: "text-2xl font-semibold tracking-tight", label: { en: "Title", zh: "页面标题" }, sample: { en: "Chats", zh: "对话" } },
  { cls: "text-base font-medium", label: { en: "Card heading", zh: "卡片标题" }, sample: { en: "Approval needed", zh: "需要审批" } },
  { cls: "text-[15px] leading-relaxed", label: { en: "Body", zh: "正文" }, sample: { en: "The agent wants to run the migration.", zh: "Agent 想运行这次迁移。" } },
  { cls: "text-sm", label: { en: "UI", zh: "界面文字" }, sample: { en: "Allow once", zh: "仅本次允许" } },
  { cls: "text-[13px]", label: { en: "Dense UI", zh: "紧凑界面" }, sample: { en: "Nightly dependency audit", zh: "每晚依赖审计" } },
  { cls: "text-xs text-muted-foreground", label: { en: "Caption", zh: "说明文字" }, sample: { en: "Updated 2 min ago", zh: "2 分钟前更新" } },
  { cls: "font-mono text-[13px]", label: { en: "Code", zh: "代码" }, sample: { en: "pnpm test --filter kit", zh: "pnpm test --filter kit" } },
]

/** Radius grows with depth (DESIGN.md §Shape). No shadow here: controls and code cast none. */
const RADII: { token: string; use: L }[] = [
  { token: "rounded-sm", use: { en: "Kbd, inline code", zh: "按键、行内代码" } },
  { token: "rounded-md", use: { en: "Small controls, menu items", zh: "小号控件、菜单项" } },
  { token: "rounded-lg", use: { en: "Controls, popovers", zh: "控件、弹出层" } },
  { token: "rounded-xl", use: { en: "Cards, dialogs", zh: "卡片、对话框" } },
  { token: "rounded-2xl", use: { en: "Toasts, code blocks", zh: "Toast、代码块" } },
  { token: "rounded-full", use: { en: "Badges, conversation chips", zh: "徽标、对话中的胶囊按钮" } },
]

/** Fluent 2's shadow ramp, named by the key shadow's blur (DESIGN.md §Elevation). */
const SHADOWS: { token: string; ring?: boolean; use: L }[] = [
  { token: "shadow-sheet", use: { en: "The main pane", zh: "主面板" } },
  { token: "shadow-2", use: { en: "Tab pill, switch thumb", zh: "标签页胶囊、开关滑块" } },
  { token: "shadow-4", ring: true, use: { en: "Small floating control, never a card", zh: "浮在内容上的小控件，不用于卡片" } },
  { token: "shadow-8", ring: true, use: { en: "Tooltip, toast", zh: "工具提示、Toast" } },
  { token: "shadow-16", ring: true, use: { en: "Popover, menu, select list", zh: "弹出层、菜单、选择列表" } },
  { token: "shadow-28", ring: true, use: { en: "Sheet, drawer", zh: "侧边面板、抽屉" } },
  { token: "shadow-64", ring: true, use: { en: "Dialog, command palette", zh: "对话框、命令面板" } },
]

const ringShadow = "0 0 0 1px var(--edge)"

function Copy({ value, zh }: { value: string; zh: boolean }) {
  return <CopyButton value={value} aria-label={zh ? `复制 ${value}` : `Copy ${value}`} className="shrink-0" />
}

/** One corner, with the radius it has in the look on screen. A pill's is no figure anyone needs. */
function RadiusSample({ token, use, zh }: { token: string; use: string; zh: boolean }) {
  const { look } = usePrefs()
  const box = React.useRef<HTMLDivElement>(null)
  const [radius, setRadius] = React.useState(0)
  React.useLayoutEffect(() => setRadius(parseFloat(getComputedStyle(box.current!).borderTopLeftRadius)), [look])
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div ref={box} className={`bg-muted h-16 border ${token}`} />
      <span className="flex items-start justify-between gap-1">
        <code className="flex min-w-0 flex-col font-mono text-[11px]">
          <span className="whitespace-nowrap">{token}</span>
          <span className="text-muted-foreground">{token === "rounded-full" ? "" : `${Number(radius.toFixed(1))}px`}</span>
        </code>
        <Copy value={token} zh={zh} />
      </span>
      <span className="text-muted-foreground text-xs text-pretty break-keep [overflow-wrap:anywhere]">{use}</span>
    </div>
  )
}

export function TokensPage() {
  const { lang } = usePrefs()
  const zh = lang === "zh"
  return (
    // A page of the Design section (src/pages/design-page.tsx gives it its title and actions).
    <div data-page="tokens">
      <p className="max-w-2xl text-[0.9375rem] text-pretty">
        {zh ? "颜色 Token 见" : "Color tokens are in "}
        <Link to="/design/color#palette" className="text-foreground font-medium underline underline-offset-4">
          {zh ? "颜色页的色板" : "the Color palette"}
        </Link>
        {zh ? "。" : "."}
      </p>

      <section className="mt-10">
        <h2 className="font-heading text-lg font-semibold">{zh ? "字体层级" : "Type scale"}</h2>
        <p className="mt-1 mb-4 max-w-2xl text-[0.9375rem] text-pretty">
          {zh ? facesText.zh : facesText.en}
        </p>
        <div className="divide-y rounded-xl border">
          {TYPE.map((t) => (
            <div key={t.cls} className="flex items-center gap-4 px-4 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-6">
                <span className="flex shrink-0 flex-col text-xs sm:w-56 lg:w-72">
                  <span className="text-muted-foreground">{t.label[lang]}</span>
                  <code className="font-mono wrap-anywhere">{t.cls}</code>
                </span>
                <span lang={zh ? "zh-CN" : "en"} className={`${t.cls} min-w-0 text-balance`}>
                  {t.sample[lang]}
                </span>
              </div>
              <Copy value={t.cls} zh={zh} />
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-heading text-lg font-semibold">{zh ? "圆角" : "Radius"}</h2>
        <p className="mt-1 mb-4 max-w-2xl text-[0.9375rem] text-pretty">
          {zh ? "表面越深，圆角越大，见" : "Radius grows with depth: see "}
          <Link to="/design/shape" className="text-foreground font-medium underline underline-offset-4">
            {zh ? "形状与层级" : "Shape and elevation"}
          </Link>
          {zh ? "。" : "."}
        </p>
        {/* Columns by the room the column has, not the viewport's: a cell is never under 8.5rem, so
            a class name stays on one line (three across beside the sidebar at 1024, six from ~1280). */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-6 gap-y-6">
          {RADII.map((r) => (
            <RadiusSample key={r.token} token={r.token} use={r.use[lang]} zh={zh} />
          ))}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-heading text-lg font-semibold">{zh ? "阴影" : "Shadow"}</h2>
        <p className="mt-1 mb-4 max-w-2xl text-[0.9375rem] text-pretty">
          {zh
            ? "阴影阶梯沿用 Fluent 2：一道锐利的主阴影叠在一圈柔和的环境阴影上，深色模式下透明度加倍。按钮、输入框和代码块没有阴影。"
            : "Fluent 2’s ramp: a sharp key shadow over a soft ambient halo, doubled in dark. Buttons, fields and code blocks cast none."}
        </p>
        <div className="bg-background grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-6 rounded-xl border p-5">
          {SHADOWS.map((s) => (
            <div key={s.token} className="flex flex-col gap-2">
              <div
                className="bg-card h-20 rounded-xl"
                style={{ boxShadow: [s.ring ? ringShadow : "", `var(--${s.token})`].filter(Boolean).join(", ") }}
              />
              <span className="flex items-center justify-between gap-1">
                <code className="font-mono text-[11px] whitespace-nowrap">
                  {s.token}
                  {s.ring ? ", ring" : ""}
                </code>
                <Copy value={s.ring ? `${s.token} ring-1 ring-edge` : s.token} zh={zh} />
              </span>
              <span className="text-muted-foreground text-xs break-keep">{s.use[lang]}</span>
            </div>
          ))}
        </div>
      </section>

      <FullRules />
    </div>
  )
}
