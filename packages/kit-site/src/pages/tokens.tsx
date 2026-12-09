import * as React from "react"

import { usePrefs } from "../site/prefs"

type Role = { zh: string; en: string }
/** `text`: a text color, shown as a sample on the `--code` surface instead of as a fill. */
type Token = { name: string; fg?: string; text?: boolean; role: Role }

/** One line per token, from DESIGN.md §Color. */
const COLOR_GROUPS: { title: Role; note?: Role; tokens: Token[] }[] = [
  {
    title: { zh: "表面", en: "Surfaces" },
    tokens: [
      { name: "background", fg: "foreground", role: { zh: "应用画布：浅色为白", en: "The app canvas: white in light" } },
      { name: "card", fg: "card-foreground", role: { zh: "放在画布上的卡片", en: "Cards on the canvas" } },
      { name: "popover", fg: "popover-foreground", role: { zh: "浮层、菜单、下拉列表", en: "Popovers, menus, select lists" } },
      { name: "surface", fg: "surface-foreground", role: { zh: "代码块与内嵌区域", en: "Code blocks and inset areas" } },
      { name: "sidebar", fg: "sidebar-foreground", role: { zh: "侧边栏", en: "The sidebar" } },
    ],
  },
  {
    title: { zh: "操作", en: "Actions" },
    tokens: [
      { name: "primary", fg: "primary-foreground", role: { zh: "平涂的墨色：每屏唯一的主操作", en: "Flat ink: the one primary action" } },
      { name: "secondary", fg: "secondary-foreground", role: { zh: "次要按钮", en: "Secondary buttons" } },
      { name: "accent", fg: "accent-foreground", role: { zh: "悬停、选中的行、菜单高亮项", en: "Hover, selected rows, the highlighted menu item" } },
      { name: "muted", fg: "muted-foreground", role: { zh: "安静的填充与次要文字", en: "Quiet fills and secondary text" } },
      { name: "highlight", fg: "foreground", role: { zh: "accent 的别名，保留给旧代码", en: "An alias of accent, kept for existing code" } },
    ],
  },
  {
    title: { zh: "品牌", en: "Brand" },
    note: {
      zh: "品牌色只用于标志，每屏最多再用于一个主操作。从不做线条、色条、下划线或标记。暗色模式下 brand-ink 与 brand 相同。",
      en: "The logo, and at most one primary call to action per view. Never a rule, stripe, underline or marker. In dark mode brand-ink equals brand.",
    },
    tokens: [
      { name: "brand", fg: "brand-foreground", role: { zh: "帝企鹅金：标志", en: "Emperor gold: the logo" } },
      { name: "brand-ink", role: { zh: "需要当文字或图标读时的金色", en: "Gold read as text or an icon on light" } },
    ],
  },
  {
    title: { zh: "状态", en: "Status" },
    note: {
      zh: "只表示状态，出现在图标、圆点或文字上；不做色条、描边或装饰。",
      en: "Status only, on an icon, a dot or a word; never a stripe, an outline or decoration.",
    },
    tokens: [
      { name: "success", fg: "success-foreground", role: { zh: "完成、在线", en: "Done, online" } },
      { name: "warning", fg: "warning-foreground", role: { zh: "等待人处理，如待批准", en: "Needs the person, e.g. a pending approval" } },
      { name: "destructive", fg: "destructive-foreground", role: { zh: "失败与危险操作", en: "Failures and destructive actions" } },
      { name: "info", fg: "info-foreground", role: { zh: "信息提示", en: "Information" } },
    ],
  },
  {
    title: { zh: "线与焦点", en: "Lines and focus" },
    tokens: [
      { name: "border", role: { zh: "发丝线：卡片、分隔线、表格", en: "The hairline: cards, separators, tables" } },
      { name: "input", role: { zh: "输入控件的边框：与 border 一样轻，无阴影", en: "Field edges: as light as border, no shadow" } },
      { name: "input-fill", role: { zh: "输入框、滑块与进度条的轨道填充", en: "The fill of inputs and of slider and progress tracks" } },
      { name: "ring", role: { zh: "冰川蓝：键盘焦点环", en: "Glacier: the keyboard focus ring" } },
      { name: "selection", fg: "selection-foreground", role: { zh: "文字选区", en: "Text selection" } },
      { name: "overlay", role: { zh: "对话框与抽屉后面的遮罩", en: "The scrim behind dialogs and sheets" } },
    ],
  },
  {
    title: { zh: "代码", en: "Code" },
    note: {
      zh: "CodeBlock 与 penguinCodeTheme（Shiki 主题）使用的颜色。语法色都在 --code 和 --code-highlight 上保持 4.5:1 以上。",
      en: "The colors CodeBlock and penguinCodeTheme (the Shiki theme) use. Every syntax color stays above 4.5:1 on --code and --code-highlight.",
    },
    tokens: [
      { name: "code", fg: "code-foreground", role: { zh: "代码块背景", en: "Code block surface" } },
      { name: "code-highlight", fg: "code-foreground", role: { zh: "高亮行", en: "A highlighted line" } },
      { name: "code-number", text: true, role: { zh: "行号", en: "Line numbers" } },
      { name: "code-keyword", text: true, role: { zh: "关键字", en: "Keywords" } },
      { name: "code-string", text: true, role: { zh: "字符串", en: "Strings" } },
      { name: "code-comment", text: true, role: { zh: "注释", en: "Comments" } },
      { name: "code-tag", text: true, role: { zh: "标签与类型", en: "Tags and types" } },
      { name: "code-constant", text: true, role: { zh: "常量与数字", en: "Constants and numbers" } },
      { name: "code-inserted", text: true, role: { zh: "diff 新增行", en: "A diff's inserted lines" } },
      { name: "code-deleted", text: true, role: { zh: "diff 删除行", en: "A diff's deleted lines" } },
      { name: "code-warning", text: true, role: { zh: "警告输出", en: "Warning output" } },
    ],
  },
  {
    title: { zh: "图表", en: "Charts" },
    tokens: [1, 2, 3, 4, 5].map((i) => ({
      name: `chart-${i}`,
      role: { zh: `第 ${i} 个数据系列`, en: `Series ${i}` },
    })),
  },
]

/** Re-renders when the color mode flips, so the computed values follow it. */
function useModeKey() {
  const [key, setKey] = React.useState(0)
  React.useEffect(() => {
    const mo = new MutationObserver(() => setKey((k) => k + 1))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => mo.disconnect()
  }, [])
  return key
}

function Swatch({ token, lang }: { token: Token; lang: "zh" | "en" }) {
  const modeKey = useModeKey()
  const [value, setValue] = React.useState("")
  React.useLayoutEffect(() => {
    setValue(getComputedStyle(document.documentElement).getPropertyValue(`--${token.name}`).trim())
  }, [token.name, modeKey])
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-token={token.name}>
      <div
        className="flex h-16 items-end rounded-lg border p-2 text-xs font-medium"
        style={
          token.text
            ? { background: "var(--code)", color: `var(--${token.name})` }
            : { background: `var(--${token.name})`, color: token.fg ? `var(--${token.fg})` : undefined }
        }
      >
        {token.text ? <span className="font-mono text-[13px]">const x = 1</span> : token.fg ? (
          <>
            Aa <span lang="zh-CN">文字</span>
          </>
        ) : null}
      </div>
      <code className="text-foreground font-mono text-[11px]">--{token.name}</code>
      <code className="text-muted-foreground font-mono text-[11px] wrap-anywhere">
        {value}
      </code>
      <p className="text-muted-foreground text-xs leading-snug text-pretty">{token.role[lang]}</p>
    </div>
  )
}

const TYPE = [
  { cls: "font-heading text-4xl font-semibold tracking-tight", label: "Display 36" },
  { cls: "font-heading text-2xl font-semibold tracking-tight", label: "Title 24" },
  { cls: "font-heading text-base font-semibold", label: "Heading 16" },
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
          <h2 className="font-heading text-lg font-semibold">{g.title[lang]}</h2>
          {g.note ? <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{g.note[lang]}</p> : null}
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
            {g.tokens.map((t) => (
              <Swatch key={t.name} token={t} lang={lang} />
            ))}
          </div>
        </section>
      ))}

      <section className="mt-12">
        <h2 className="font-heading text-lg font-semibold">{zh ? "字体层级" : "Type scale"}</h2>
        <p className="text-muted-foreground mt-1 mb-4 max-w-2xl text-sm">
          {zh ? (
            <>
              拉丁文字用 Geist，代码用 Geist Mono，中文用系统界面字体。换字体时设置 <code className="font-mono whitespace-nowrap">--font-sans-latin</code>
              ，中英文页面都会跟着变；代码字体是 <code className="font-mono whitespace-nowrap">--font-mono</code>。
            </>
          ) : (
            <>
              Geist for Latin text, Geist Mono for code, the platform UI face for Chinese. To change the face, set{" "}
              <code className="font-mono whitespace-nowrap">--font-sans-latin</code>: English and Chinese pages both follow it. The code face is{" "}
              <code className="font-mono whitespace-nowrap">--font-mono</code>.
            </>
          )}
        </p>
        <div className="divide-y rounded-xl border">
          {TYPE.map((t) => (
            <div key={t.label} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-6">
              <span className="text-muted-foreground w-24 shrink-0 text-xs">{t.label}</span>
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
          {zh
            ? "每一级都是发丝线加阴影，放在它所属的表面上。暗色模式下层级主要靠表面变亮，阴影只负责分隔。"
            : "Each level is a hairline plus a shadow, on the surface it belongs to. In dark mode a level reads mostly as its surface stepping lighter; the shadow only separates."}
        </p>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-5">
          {(
            [
              ["sm", "xs", "card", { en: "Badge, kbd", zh: "徽标、kbd" }],
              ["md", "xs", "card", { en: "Control", zh: "控件" }],
              ["lg", "md", "popover", { en: "Popover, menu", zh: "浮层、菜单" }],
              ["xl", "sm", "card", { en: "Card", zh: "卡片" }],
              ["2xl", "lg", "popover", { en: "Dialog, sheet", zh: "对话框、侧边面板" }],
            ] as const
          ).map(([r, s, surface, use]) => (
            <div key={r} className="flex flex-col gap-2">
              <div
                className="h-24 border"
                style={{ background: `var(--${surface})`, borderRadius: `var(--radius-${r})`, boxShadow: `var(--shadow-${s})` }}
              />
              <code className="text-muted-foreground flex flex-col font-mono text-[11px]">
                <span>radius-{r}</span>
                <span>{zh ? `shadow-${s}，${surface} 表面` : `shadow-${s} on ${surface}`}</span>
              </code>
              <span className="text-muted-foreground text-xs">{use[lang]}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
