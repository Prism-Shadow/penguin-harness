import * as React from "react"
import { Link, NavLink, useLocation, useParams } from "react-router"
import { CheckIcon, CopyIcon, FullscreenIcon, MonitorIcon, RotateCwIcon, SmartphoneIcon, TabletIcon } from "lucide-react"
import {
  Button,
  Separator,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  buttonVariants,
} from "@prismshadow/penguin-kit"

import { CodeView } from "../site/code"
import { blockCategories, blocks, categoryTitles, loadBlock, loadBlockSource, type BlockMeta } from "../site/blocks"
import { PageHero } from "../site/page-hero"
import { htmlLang, usePrefs } from "../site/prefs"

const copy = {
  en: {
    title: "Building blocks for agent tools",
    lead: "Whole screens composed from the kit: settings, checks, reviews, file browsers, dashboards and sign-in. Open one, read its source, copy it into your app.",
    browse: "Browse blocks",
    components: "View components",
    preview: "Preview",
    code: "Code",
    viewport: "Preview width",
    desktop: "Desktop",
    tablet: "Tablet",
    mobile: "Phone",
    open: "Open in a new tab",
    reload: "Reload preview",
    copySource: "Copy source",
    copied: "Copied",
    categories: "Block categories",
  },
  zh: {
    // The hero sets keep-all, so Chinese breaks only at spaces; the <wbr> gives a phone two even
    // lines ("为 Agent 工具 / 打造的整屏区块") instead of stranding "为 Agent" on its own line.
    title: (
      <>
        为 Agent 工具
        <wbr />
        打造的整屏区块
      </>
    ),
    lead: "用组件库拼好的完整界面：设置、检查、清理确认、文件浏览、控制台和登录。打开一个，读它的源码，复制到你的应用里。",
    browse: "浏览区块",
    components: "查看组件",
    preview: "预览",
    code: "代码",
    viewport: "预览宽度",
    desktop: "桌面",
    tablet: "平板",
    mobile: "手机",
    open: "在新标签页打开",
    reload: "重新加载预览",
    copySource: "复制源码",
    copied: "已复制",
    categories: "区块分类",
  },
}

const base = import.meta.env.BASE_URL.replace(/\/$/, "")
const widths = { desktop: "100%", tablet: "768px", mobile: "390px" } as const
type Viewport = keyof typeof widths

/** ui.shadcn.com's /blocks: a hero, category tabs, then one viewer per block. */
export function BlocksPage() {
  const { category = "featured" } = useParams()
  const { lang } = usePrefs()
  const t = copy[lang]
  const shown = blocks.filter((b) => (category === "featured" ? b.meta.featured : b.meta.category === category))
  const { hash } = useLocation()
  // A link to one block (the search menu's) lands on it once the page has laid out.
  React.useEffect(() => {
    if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }))
  }, [hash, category])
  return (
    <div className="flex flex-1 flex-col" data-page="blocks">
      <PageHero
        title={t.title}
        lead={t.lead}
        actions={
          <>
            <a href="#blocks" className={buttonVariants({ size: "lg" })}>
              {t.browse}
            </a>
            <Link to="/docs/components" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              {t.components}
            </Link>
          </>
        }
      />
      <div id="blocks" className="mx-auto w-full max-w-[1400px] scroll-mt-20 px-4 pb-20 md:px-6">
        <nav aria-label={t.categories} className="kit-scroll-x mb-8 flex gap-1 overflow-x-auto">
          {blockCategories
            .filter((c) => c === "featured" || blocks.some((b) => b.meta.category === c))
            .map((c) => (
              <NavLink
                key={c}
                to={c === "featured" ? "/blocks" : `/blocks/${c}`}
                end
                className={({ isActive }) =>
                  cn(
                    "kit-nav-link shrink-0 rounded-md px-3 py-1.5 text-base transition-colors",
                    isActive ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground"
                  )
                }
              >
                {categoryTitles[c][lang]}
              </NavLink>
            ))}
        </nav>
        <div className="flex flex-col gap-16">
          {shown.map((b) => (
            <BlockViewer key={b.name} name={b.name} meta={b.meta} />
          ))}
        </div>
      </div>
    </div>
  )
}

function useIsNarrow() {
  const query = "(max-width: 767px)"
  const [narrow, setNarrow] = React.useState(() => matchMedia(query).matches)
  React.useEffect(() => {
    const mql = matchMedia(query)
    const on = () => setNarrow(mql.matches)
    mql.addEventListener("change", on)
    return () => mql.removeEventListener("change", on)
  }, [])
  return narrow
}

/**
 * One block: a toolbar (Preview / Code, the description, viewport widths, open and reload, the
 * block's name) over an iframe of /view/blocks/<name>. On a phone the frame keeps a desktop
 * viewport and is scaled to fit, as ui.shadcn.com shows a picture of the desktop block there.
 */
export function BlockViewer({ name, meta }: { name: string; meta: BlockMeta }) {
  const { lang, mode } = usePrefs()
  const t = copy[lang]
  const narrow = useIsNarrow()
  const [view, setView] = React.useState<"preview" | "code">("preview")
  const [viewport, setViewport] = React.useState<Viewport>("desktop")
  const [source, setSource] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)
  const [reload, setReload] = React.useState(0)
  const height = meta.height ?? 720
  const src = `${base}/view/blocks/${name}?${new URLSearchParams({ mode, lang })}`

  React.useEffect(() => {
    loadBlockSource(name).then(setSource)
  }, [name])

  const frame = (
    <iframe key={reload} src={src} title={`${t.preview}: ${name}`} loading="lazy" className="block size-full" data-block-frame={name} />
  )

  return (
    <section id={name} className="scroll-mt-20" aria-label={meta.description[lang]} data-block={name}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Tabs value={view} onValueChange={(v) => setView(v as "preview" | "code")} className="max-md:hidden">
          <TabsList>
            <TabsTrigger value="preview">{t.preview}</TabsTrigger>
            <TabsTrigger value="code">{t.code}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Separator orientation="vertical" className="h-4 max-md:hidden" />
        <p className="min-w-0 flex-1 text-sm font-medium text-pretty">{meta.description[lang]}</p>
        <div className="flex items-center gap-2 max-md:hidden">
          <div className="flex items-center gap-1 rounded-lg border p-0.5">
            <ToggleGroup
              size="sm"
              value={[viewport]}
              onValueChange={(v) => v[0] && setViewport(v[0] as Viewport)}
              aria-label={t.viewport}
            >
              {(["desktop", "tablet", "mobile"] as const).map((v) => (
                <Tooltip key={v}>
                  <TooltipTrigger render={<ToggleGroupItem value={v} aria-label={t[v]} />}>
                    {v === "desktop" ? <MonitorIcon /> : v === "tablet" ? <TabletIcon /> : <SmartphoneIcon />}
                  </TooltipTrigger>
                  <TooltipContent>{t[v]}</TooltipContent>
                </Tooltip>
              ))}
            </ToggleGroup>
            <Separator orientation="vertical" className="h-4" />
            <IconAction label={t.open} render={<a href={src} target="_blank" rel="noreferrer" />}>
              <FullscreenIcon />
            </IconAction>
            <IconAction label={t.reload} onClick={() => setReload((n) => n + 1)}>
              <RotateCwIcon />
            </IconAction>
          </div>
          <Separator orientation="vertical" className="h-4" />
          <Button
            variant="outline"
            size="sm"
            className="font-mono"
            onClick={async () => {
              if (!source) return
              await navigator.clipboard.writeText(source)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
            aria-label={`${t.copySource}: ${name}.tsx`}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
            {name}.tsx
          </Button>
          <span role="status" aria-live="polite" className="sr-only">
            {copied ? t.copied : ""}
          </span>
        </div>
        <code className="text-muted-foreground font-mono text-sm md:hidden" lang="en">
          {name}
        </code>
      </div>
      {view === "code" && !narrow ? (
        <div lang="en" className="kit-block-code overflow-hidden rounded-xl border" style={{ height }}>
          {source ? <CodeView code={source} className="h-full [&_pre]:h-full [&_pre]:overflow-auto" /> : null}
        </div>
      ) : narrow ? (
        <ScaledFrame src={src} name={name} height={height} title={`${t.preview}: ${name}`} />
      ) : (
        <div className="bg-muted/40 overflow-hidden rounded-xl border" style={{ height }}>
          <div
            className="bg-background mx-auto h-full"
            style={{ width: widths[viewport], maxWidth: "100%", boxShadow: viewport === "desktop" ? undefined : "0 0 0 1px var(--border)" }}
            lang={htmlLang(lang)}
          >
            {frame}
          </div>
        </div>
      )}
    </section>
  )
}

function IconAction({
  label,
  render,
  onClick,
  children,
}: {
  label: string
  render?: React.ReactElement
  onClick?: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          render ? (
            // A link stays a link (button.mdx, As Link): only its look comes from the button.
            React.cloneElement(render as React.ReactElement<{ className?: string; "aria-label"?: string }>, {
              "aria-label": label,
              className: buttonVariants({ variant: "ghost", size: "icon-sm" }),
            })
          ) : (
            <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />
          )
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** A desktop-width frame shrunk to the column, inert: a live picture of the block. */
function ScaledFrame({ src, name, height, title }: { src: string; name: string; height: number; title: string }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [scale, setScale] = React.useState(0.3)
  const width = 1280
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setScale(el.clientWidth / width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const frameHeight = Math.round(height * 1.1)
  return (
    <a href={src} target="_blank" rel="noreferrer" aria-label={title} className="block">
      <div ref={ref} className="overflow-hidden rounded-xl border" style={{ height: frameHeight * scale }}>
        <iframe
          src={src}
          title={title}
          tabIndex={-1}
          loading="lazy"
          aria-hidden
          className="pointer-events-none origin-top-left"
          style={{ width, height: frameHeight, transform: `scale(${scale})` }}
          data-block-frame={name}
        />
      </div>
    </a>
  )
}

/** /view/blocks/<name>: the block alone, filling the viewport (the iframe /blocks previews). */
export function BlockView() {
  const { name = "" } = useParams()
  const [Block, setBlock] = React.useState<React.ComponentType | null | undefined>(undefined)
  React.useEffect(() => {
    loadBlock(name).then((b) => setBlock(() => b))
  }, [name])
  if (Block === undefined) return null
  if (Block === null) return <p className="text-muted-foreground p-10 text-sm">Not found: {name}</p>
  return (
    <div className="bg-background min-h-svh" data-view-block={name}>
      <Block />
    </div>
  )
}
