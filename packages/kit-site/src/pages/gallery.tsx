import * as React from "react"
import { Link, useParams } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon, MonitorIcon, RotateCwIcon, SmartphoneIcon } from "lucide-react"
import {
  Button,
  ButtonGroup,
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
  groupTitles,
  pictureSrc,
  subjects,
  surfaceCopy,
  surfaceSequence,
  type Surface,
  type View,
} from "../site/gallery"
import { NotFound } from "../site/not-found"
import { PageHero } from "../site/page-hero"
import { htmlLang, usePrefs } from "../site/prefs"
import { SiteFrame } from "../site/site-frame"
import { strings } from "../site/strings"

const copy = {
  en: {
    title: "The PenguinHarness app",
    lead: "Every page of the app this kit was made for, running on example data. Open one and use it.",
    openApp: "Open the app",
    view: "Window width",
    desktop: "Desktop",
    phone: "Phone",
    open: "Open in a new tab",
    reload: "Reload",
    frame: (title: string) => `The app: ${title}`,
    pan: (title: string) => `The app at desktop width, scrolls sideways: ${title}`,
  },
  zh: {
    title: "PenguinHarness 应用",
    // The lead breaks at its phrases, never inside a word (接口): keep-all plus a <wbr> where a
    // line may end.
    lead: (
      <span className="[word-break:keep-all]">
        这套组件就是为它做的。
        <wbr />
        每个页面都能打开试用，
        <wbr />
        里面是示例数据。
      </span>
    ),
    openApp: "打开应用",
    view: "窗口宽度",
    desktop: "桌面",
    phone: "手机",
    open: "在新标签页打开",
    reload: "重新加载",
    frame: (title: string) => `应用：${title}`,
    pan: (title: string) => `桌面宽度的应用，可左右滚动：${title}`,
  },
}

/** The mode the site is showing, with “system” resolved: the frame and the pictures take one or the other. */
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

/** /gallery: the surfaces by group, each a card with a part of its picture. */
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
          <a href={appSrc(surfaceSequence[0], mode, lang)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            {t.openApp}
            <ExternalLinkIcon data-icon="inline-end" />
          </a>
        }
      />
      <div id="surfaces" className="mx-auto flex w-full max-w-[1400px] scroll-mt-6 flex-col gap-12 px-(--site-page-px) pb-20">
        {SURFACE_GROUPS.map((g) => (
          <section key={g.id} aria-labelledby={`group-${g.id}`}>
            <h2 id={`group-${g.id}`} className="font-heading mb-4 text-xl font-semibold tracking-tight">
              {groupTitles[g.id][lang]}
            </h2>
            <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
              {g.surfaces.map((s) => (
                <li key={s.id}>
                  <SurfaceCard surface={s} mode={mode} first={surfaceSequence.indexOf(s) < FIRST_CARDS} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

/** The cards of the first screen, on the widest page. */
const FIRST_CARDS = 6

function SurfaceCard({ surface, mode, first }: { surface: Surface; mode: "light" | "dark"; first: boolean }) {
  const { lang } = usePrefs()
  const c = surfaceCopy[surface.id]
  return (
    <Link to={`/gallery/${surface.id}`} className="group/card flex flex-col gap-3 rounded-xl outline-none" data-surface={surface.id}>
      <div className="bg-muted aspect-[16/10] overflow-hidden rounded-lg border transition-colors group-hover/card:border-ring/60 group-focus-visible/card:ring-ring/50 group-focus-visible/card:ring-3">
        <img
          src={pictureSrc(surface.id, mode, lang)}
          alt=""
          width={VIEWS.phone.width}
          height={VIEWS.phone.height}
          // All of them at once, about 1 MB, those of the first screen before the others: a jump to the end finds its pictures there.
          fetchPriority={first ? "high" : "low"}
          decoding="async"
          className="block h-auto w-full"
          style={{ translate: `0 ${(-100 * subjects[surface.id]) / VIEWS.phone.height}%` }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">{c.title[lang]}</h3>
        <p className="text-muted-foreground text-sm text-pretty">{c.description[lang]}</p>
      </div>
    </Link>
  )
}

/** /gallery/<surface>: the live app at that surface. */
export function GallerySurface() {
  const { id = "" } = useParams()
  const { lang } = usePrefs()
  const t = copy[lang]
  const mode = useShownMode()
  const narrow = useIsNarrow()
  const i = surfaceSequence.findIndex((s) => s.id === id)
  const surface = surfaceSequence[i]
  const [view, setView] = React.useState<View | null>(null)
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
        <header ref={columnRef} className="relative mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <p className="text-muted-foreground absolute bottom-full mb-2 text-sm max-lg:hidden">{groupTitles[surface.group][lang]}</p>
          <div className="min-w-0 flex-[1_1_20rem]">
            <h1 className="font-heading scroll-m-6 text-3xl font-semibold tracking-tight">{c.title[lang]}</h1>
            <p className="text-muted-foreground mt-2 max-w-[40rem] text-base text-pretty">{c.description[lang]}</p>
          </div>
          {/* Beside the words where both have room, and under them, at the window's own edge, where not. */}
          <div className="flex shrink-0 items-center gap-2">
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
            <ButtonGroup>
              <IconAction label={t.open} render={<a href={src} target="_blank" rel="noreferrer" />}>
                <ExternalLinkIcon />
              </IconAction>
              <IconAction label={t.reload} onClick={() => setReload((n) => n + 1)}>
                <RotateCwIcon />
              </IconAction>
            </ButtonGroup>
          </div>
        </header>

        <LiveFrame key={`${src}#${reload}#${shownView}`} src={src} view={shownView} title={t.frame(c.title[lang])} panLabel={t.pan(c.title[lang])} />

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
          <SiteFrame
            src={src}
            title={title}
            className="origin-top-left"
            style={{ width: size.width, height: size.height, transform: scale === 1 ? undefined : `scale(${scale})` }}
            data-gallery-frame
          />
        ) : null}
      </div>
    </div>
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
