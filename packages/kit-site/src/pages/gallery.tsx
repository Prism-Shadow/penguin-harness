import * as React from "react"
import { Link, useParams } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon, MonitorIcon, RotateCwIcon, SmartphoneIcon } from "lucide-react"
import {
  Button,
  ButtonGroup,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
  cn,
} from "@prismshadow/penguin-kit"

import {
  SURFACE_GROUPS,
  VIEWS,
  appSrc,
  captureInfo,
  groupTitles,
  stillSrc,
  surfaceCopy,
  surfaceSequence,
  thumbSrc,
  type CaptureSet,
  type Surface,
  type View,
} from "../site/gallery"
import { NotFound } from "../site/not-found"
import { PageHero } from "../site/page-hero"
import { htmlLang, usePrefs } from "../site/prefs"
import { strings } from "../site/strings"

const copy = {
  en: {
    title: "The PenguinHarness app, rebuilt on the kit",
    lead: "Every surface of the app, live against a demo API, beside the original.",
    browse: "Browse surfaces",
    openApp: "Open the app",
    live: "Live",
    compare: "Compare",
    view: "Window width",
    desktop: "Desktop",
    phone: "Phone",
    layout: "Comparison",
    sideBySide: "Side by side",
    slider: "Slider",
    open: "Open in a new tab",
    reload: "Reload",
    before: "Original",
    after: "Rewrite",
    divider: "Original and rewrite divider",
    noStill: "Not captured yet.",
    frame: (title: string) => `The app: ${title}`,
    pan: (title: string) => `The app at desktop width, scrolls sideways: ${title}`,
  },
  zh: {
    // The hero sets keep-all, so Chinese breaks only at spaces: a phone gets “用 kit 重写的 /
    // PenguinHarness 应用”.
    title: "用 kit 重写的 PenguinHarness 应用",
    // The lead breaks at its phrases, never inside a word (接口): keep-all plus a <wbr> where a
    // line may end.
    lead: (
      <span className="[word-break:keep-all]">
        应用的每个界面，
        <wbr />
        接上演示接口
        <wbr />
        实时运行，
        <wbr />
        旁边是原版。
      </span>
    ),
    browse: "浏览界面",
    openApp: "打开应用",
    live: "实时",
    compare: "对比",
    view: "窗口宽度",
    desktop: "桌面",
    phone: "手机",
    layout: "对比方式",
    sideBySide: "并排",
    slider: "滑块",
    open: "在新标签页打开",
    reload: "重新加载",
    before: "原版",
    after: "新版",
    divider: "原版与新版的分界",
    noStill: "还没有截图。",
    frame: (title: string) => `应用：${title}`,
    pan: (title: string) => `桌面宽度的应用，可左右滚动：${title}`,
  },
}

/** The mode the site is showing, with “system” resolved: the frame and the stills take one or the other. */
function useShownMode(): "light" | "dark" {
  const { mode } = usePrefs()
  const [systemDark, setSystemDark] = React.useState(() => matchMedia("(prefers-color-scheme: dark)").matches)
  React.useEffect(() => {
    const mql = matchMedia("(prefers-color-scheme: dark)")
    const on = () => setSystemDark(mql.matches)
    mql.addEventListener("change", on)
    return () => mql.removeEventListener("change", on)
  }, [])
  return mode === "dark" || (mode === "system" && systemDark) ? "dark" : "light"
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

/** The width an element is laid out at, kept current. */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = React.useRef<T>(null)
  const [width, setWidth] = React.useState(0)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(el)
    setWidth(el.getBoundingClientRect().width)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

/**
 * The smallest scale the 1440px desktop window is shown at. Under it the app's 13px text is below
 * 8px and nothing can be read or clicked, so a column too narrow for it (under 864px) opens on the
 * phone view; asked for the desktop anyway, the window keeps this scale and scrolls sideways.
 */
const DESKTOP_SCALE_FLOOR = 0.6

const shortCommit = (set: CaptureSet) => captureInfo[set]?.commit?.slice(0, 7)

/** /gallery: the surfaces by group, each a card with the rewritten app’s picture. */
export function GalleryIndex() {
  const { lang } = usePrefs()
  const mode = useShownMode()
  const t = copy[lang]
  return (
    <div className="flex flex-1 flex-col" data-page="gallery">
      <PageHero
        title={t.title}
        lead={t.lead}
        actions={
          <>
            <a href="#surfaces" className={buttonVariants({ size: "lg" })}>
              {t.browse}
            </a>
            <a
              href={appSrc(surfaceSequence[0], mode, lang)}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "secondary", size: "lg" })}
            >
              {t.openApp}
              <ExternalLinkIcon data-icon="inline-end" />
            </a>
          </>
        }
      />
      <div id="surfaces" className="mx-auto flex w-full max-w-[1400px] scroll-mt-20 flex-col gap-12 px-(--site-page-px) pb-20">
        {SURFACE_GROUPS.map((g) => (
          <section key={g.id} aria-labelledby={`group-${g.id}`}>
            <h2 id={`group-${g.id}`} className="font-heading mb-4 text-xl font-semibold tracking-tight">
              {groupTitles[g.id][lang]}
            </h2>
            <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {g.surfaces.map((s) => (
                <li key={s.id}>
                  <SurfaceCard surface={s} mode={mode} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

function SurfaceCard({ surface, mode }: { surface: Surface; mode: "light" | "dark" }) {
  const { lang } = usePrefs()
  const c = surfaceCopy[surface.id]
  return (
    <Link to={`/gallery/${surface.id}`} className="group/card flex flex-col gap-3 rounded-xl outline-none" data-surface={surface.id}>
      <div className="bg-muted overflow-hidden rounded-lg border transition-colors group-hover/card:border-ring/60 group-focus-visible/card:ring-ring/50 group-focus-visible/card:ring-3">
        <img
          src={thumbSrc(surface.id, mode, lang)}
          alt=""
          width={640}
          height={400}
          loading="lazy"
          decoding="async"
          className="block aspect-[16/10] w-full object-cover object-top"
        />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{c.title[lang]}</h3>
        <p className="text-muted-foreground text-sm text-pretty">{c.description[lang]}</p>
      </div>
    </Link>
  )
}

/** /gallery/<surface>: the live app at that surface, or the original and the rewrite compared. */
export function GallerySurface() {
  const { id = "" } = useParams()
  const { lang } = usePrefs()
  const t = copy[lang]
  const mode = useShownMode()
  const narrow = useIsNarrow()
  const i = surfaceSequence.findIndex((s) => s.id === id)
  const surface = surfaceSequence[i]
  const [tab, setTab] = React.useState<"live" | "compare">("live")
  const [view, setView] = React.useState<View | null>(null)
  const [layout, setLayout] = React.useState<"side" | "slider">("side")
  const [reload, setReload] = React.useState(0)
  const [columnRef, column] = useWidth<HTMLDivElement>()
  if (!surface) return <NotFound />
  // A phone, and any column too narrow to show the desktop window legibly, sees the phone layout
  // until it asks for the desktop one.
  const cramped = column ? column / VIEWS.desktop.width < DESKTOP_SCALE_FLOOR : narrow
  const shownView: View = view ?? (cramped ? "phone" : "desktop")
  const c = surfaceCopy[surface.id]
  const src = appSrc(surface, mode, lang)
  const prev = surfaceSequence[i - 1]
  const next = surfaceSequence[i + 1]

  return (
    // The page gutter and title line every page shares (app.css, --site-page-px / --site-page-pt);
    // a wide page is left-aligned in a 72rem box, as the components index is.
    <div className="flex min-w-0 flex-1 flex-col px-(--site-page-px) pt-(--site-page-pt)">
      <article className="w-full max-w-[72rem] min-w-0 pb-6 lg:pb-8" data-page="gallery-surface" data-surface={surface.id}>
        {/* The h1 is the first thing in the column, on the title line every page shares; from lg the
            group's name sits over it in the padding (below lg the sidebar sheet names the group). */}
        <header className="relative mb-6">
          <p className="text-muted-foreground absolute bottom-full mb-2 text-sm max-lg:hidden">{groupTitles[surface.group][lang]}</p>
          <h1 className="font-heading scroll-m-24 text-3xl font-semibold tracking-tight">{c.title[lang]}</h1>
          <p className="text-muted-foreground mt-2 max-w-[40rem] text-base text-pretty">{c.description[lang]}</p>
        </header>

        <div ref={columnRef} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Tabs value={tab} onValueChange={(v) => setTab(v as "live" | "compare")}>
            <TabsList>
              <TabsTrigger value="live">{t.live}</TabsTrigger>
              <TabsTrigger value="compare">{t.compare}</TabsTrigger>
            </TabsList>
          </Tabs>
          {/* One 32px row: default-size tabs, joined outline groups of the default size, and open /
              reload as a joined outline pair (no bordered box around loose ghost toggles). */}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {tab === "compare" ? (
              <ToggleGroup
                variant="outline"
                spacing={0}
                value={[layout]}
                onValueChange={(v) => v[0] && setLayout(v[0] as "side" | "slider")}
                aria-label={t.layout}
              >
                <ToggleGroupItem value="side">{t.sideBySide}</ToggleGroupItem>
                <ToggleGroupItem value="slider">{t.slider}</ToggleGroupItem>
              </ToggleGroup>
            ) : null}
            <ToggleGroup variant="outline" spacing={0} value={[shownView]} onValueChange={(v) => v[0] && setView(v[0] as View)} aria-label={t.view}>
              {(["desktop", "phone"] as const).map((v) => (
                <Tooltip key={v}>
                  <TooltipTrigger render={<ToggleGroupItem value={v} aria-label={t[v]} />}>
                    {v === "desktop" ? <MonitorIcon /> : <SmartphoneIcon />}
                  </TooltipTrigger>
                  <TooltipContent>{t[v]}</TooltipContent>
                </Tooltip>
              ))}
            </ToggleGroup>
            {tab === "live" ? (
              <ButtonGroup>
                <IconAction label={t.open} render={<a href={src} target="_blank" rel="noreferrer" />}>
                  <ExternalLinkIcon />
                </IconAction>
                <IconAction label={t.reload} onClick={() => setReload((n) => n + 1)}>
                  <RotateCwIcon />
                </IconAction>
              </ButtonGroup>
            ) : null}
          </div>
        </div>

        {tab === "live" ? (
          <LiveFrame key={`${src}#${reload}#${shownView}`} src={src} view={shownView} title={t.frame(c.title[lang])} panLabel={t.pan(c.title[lang])} />
        ) : layout === "side" ? (
          <SideBySide surface={surface} view={shownView} mode={mode} />
        ) : (
          <CompareSlider key={`${surface.id}-${shownView}`} surface={surface} view={shownView} mode={mode} />
        )}

        <nav aria-label={strings[lang].pager} className="mt-12 flex min-h-16 items-center justify-between gap-2">
          {prev ? (
            <Link to={`/gallery/${prev.id}`} className={buttonVariants({ variant: "secondary", size: "sm", className: "max-w-[calc(50%-0.25rem)]! text-left" })}>
              <ChevronLeftIcon data-icon="inline-start" />
              {surfaceCopy[prev.id].title[lang]}
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link to={`/gallery/${next.id}`} className={buttonVariants({ variant: "secondary", size: "sm", className: "max-w-[calc(50%-0.25rem)]! text-right" })}>
              {surfaceCopy[next.id].title[lang]}
              <ChevronRightIcon data-icon="inline-end" />
            </Link>
          ) : null}
        </nav>
      </article>
    </div>
  )
}

/**
 * The real app in a frame at the view’s window size. The desktop window (1440 × 900) is scaled
 * down to the column, so the app lays out exactly as it does at that size, but never under
 * DESKTOP_SCALE_FLOOR: in a narrower column it keeps that scale and the stage scrolls sideways.
 * The phone (390 × 844) is shown at its own size.
 */
function LiveFrame({ src, view, title, panLabel }: { src: string; view: View; title: string; panLabel: string }) {
  const { lang } = usePrefs()
  const size = VIEWS[view]
  const [ref, width] = useWidth<HTMLDivElement>()
  const fit = width ? width / size.width : 0
  const pans = view === "desktop" && fit > 0 && fit < DESKTOP_SCALE_FLOOR
  const scale = view === "desktop" ? (pans ? DESKTOP_SCALE_FLOOR : fit) : Math.min(1, fit || 1)
  return (
    // On a wide column the phone sits on a tinted stage; on a phone it is the column itself.
    <div
      ref={ref}
      // A stage that scrolls is reachable from the keyboard (arrow keys scroll it).
      tabIndex={pans ? 0 : undefined}
      role={pans ? "group" : undefined}
      aria-label={pans ? panLabel : undefined}
      data-gallery-stage={pans ? "pan" : "fit"}
      className={cn(
        "w-full",
        pans && "focus-visible:ring-ring/50 overflow-x-auto rounded-xl outline-none focus-visible:ring-3",
        view === "phone" && "flex justify-center",
        view === "phone" && width >= 32 * 16 && "bg-muted/40 rounded-xl border py-6"
      )}
    >
      <div
        className="bg-background overflow-hidden rounded-xl border"
        style={{ width: size.width * scale || undefined, height: size.height * scale || size.height * 0.5 }}
        lang={htmlLang(lang)}
      >
        {scale ? (
          <iframe
            src={src}
            title={title}
            className="block origin-top-left border-0"
            style={{ width: size.width, height: size.height, transform: scale === 1 ? undefined : `scale(${scale})` }}
            data-gallery-frame
          />
        ) : null}
      </div>
    </div>
  )
}

/** One still, or a note where the set has no picture of this surface yet. */
function Still({ set, surface, view, mode, className }: { set: CaptureSet; surface: Surface; view: View; mode: "light" | "dark"; className?: string }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const size = VIEWS[view]
  const [missing, setMissing] = React.useState(false)
  const src = stillSrc(set, view, surface.id, mode, lang)
  React.useEffect(() => setMissing(false), [src])
  if (missing) {
    return (
      <div className={cn("text-muted-foreground bg-muted/40 flex items-center justify-center text-sm", className)} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
        {t.noStill}
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={`${set === "before" ? t.before : t.after}: ${surfaceCopy[surface.id].title[lang]}`}
      width={size.width}
      height={size.height}
      decoding="async"
      draggable={false}
      onError={() => setMissing(true)}
      className={cn("block h-auto w-full select-none", className)}
    />
  )
}

function StillCaption({ set }: { set: CaptureSet }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const commit = shortCommit(set)
  return (
    <figcaption className="flex items-baseline gap-2 text-sm">
      <span className="font-medium">{set === "before" ? t.before : t.after}</span>
      {commit ? (
        <code className="text-muted-foreground font-mono text-xs" lang="en">
          {commit}
        </code>
      ) : null}
    </figcaption>
  )
}

/** The original and the rewrite next to each other; two desktop windows stack below md. */
function SideBySide({ surface, view, mode }: { surface: Surface; view: View; mode: "light" | "dark" }) {
  return (
    <div className={cn("grid gap-4", view === "desktop" ? "md:grid-cols-2" : "mx-auto max-w-[49rem] grid-cols-2")} data-compare="side">
      {(["before", "after"] as const).map((set) => (
        <figure key={set} className="flex min-w-0 flex-col gap-2">
          <StillCaption set={set} />
          <div className="overflow-hidden rounded-xl border">
            <Still set={set} surface={surface} view={view} mode={mode} />
          </div>
        </figure>
      ))}
    </div>
  )
}

/**
 * The two stills stacked, the original on the left of a divider and the rewrite on its right.
 * Drag anywhere on the picture, or focus the handle and use the arrow keys (Shift for a bigger
 * step, Home and End for the edges).
 */
function CompareSlider({ surface, view, mode }: { surface: Surface; view: View; mode: "light" | "dark" }) {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [at, setAt] = React.useState(50)
  const stage = React.useRef<HTMLDivElement>(null)
  const dragging = React.useRef(false)
  const moveTo = (clientX: number) => {
    const r = stage.current?.getBoundingClientRect()
    if (!r || !r.width) return
    setAt(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)))
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2
    const next =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? at - step
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? at + step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? 100
              : null
    if (next === null) return
    e.preventDefault()
    setAt(Math.min(100, Math.max(0, next)))
  }
  return (
    <figure className={cn("flex flex-col gap-2", view === "phone" && "mx-auto w-full max-w-[24.375rem]")} data-compare="slider">
      <div className="flex items-baseline justify-between gap-4">
        <StillCaption set="before" />
        <StillCaption set="after" />
      </div>
      <div
        ref={stage}
        className="relative cursor-ew-resize touch-pan-y overflow-hidden rounded-xl border select-none"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          moveTo(e.clientX)
        }}
        onPointerMove={(e) => dragging.current && moveTo(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <Still set="after" surface={surface} view={view} mode={mode} />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>
          <Still set="before" surface={surface} view={view} mode={mode} />
        </div>
        <div className="pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-white/90 shadow-[0_0_0_1px_rgb(0_0_0/0.25)]" style={{ left: `${at}%` }} />
        <div
          role="slider"
          tabIndex={0}
          aria-label={t.divider}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(at)}
          aria-valuetext={`${t.before} ${Math.round(at)}%`}
          onKeyDown={onKeyDown}
          className="bg-background text-foreground focus-visible:ring-ring/50 absolute top-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-sm outline-none focus-visible:ring-3"
          style={{ left: `${at}%` }}
        >
          <ChevronLeftIcon className="size-3.5" />
          <ChevronRightIcon className="-ml-1 size-3.5" />
        </div>
      </div>
    </figure>
  )
}

function IconAction({ label, render, onClick, children }: { label: string; render?: React.ReactElement; onClick?: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          render ? (
            // data-slot="button" lets ButtonGroup join it to its neighbour like a Button.
            React.cloneElement(render as React.ReactElement<{ className?: string; "aria-label"?: string; "data-slot"?: string }>, {
              "aria-label": label,
              "data-slot": "button",
              className: buttonVariants({ variant: "outline", size: "icon" }),
            })
          ) : (
            <Button variant="outline" size="icon" aria-label={label} onClick={onClick} />
          )
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
