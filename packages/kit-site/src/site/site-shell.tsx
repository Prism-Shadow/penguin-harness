import * as React from "react"
import { createPortal } from "react-dom"
import { Link, Outlet, useLocation } from "react-router"
import { FolderIcon, FolderOpenIcon, LanguagesIcon, MoonIcon, PaletteIcon, PanelRightIcon, SearchIcon, SunIcon } from "kubai-icons-react/line"
import {
  AppShell,
  AppShellBody,
  AppShellSkipLink,
  AppShellSurface,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Kbd,
  KbdGroup,
  Sidebar,
  SidebarColumn,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarOpenOnly,
  SidebarProvider,
  SidebarRailOnly,
  SidebarSplitRow,
  SidebarTrigger,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  formatHotkey,
  useSidebar,
} from "@prismshadow/penguin-kit"

import { brandMark } from "./brand-mark"
import { pageTitle } from "./document-title"
import { LoadBoundary } from "./load-boundary"
import { Logo } from "./logo"
import { NavIcon } from "./nav-icon"
import { PAGE_ID, usePageScroll } from "./page-scroller"
import { usePageFold } from "./page-fold"
import { type Lang, type Look, usePrefs } from "./prefs"
import { KIT_SOURCE } from "./repository"
import { preload } from "./routes"
import { SiteFooter } from "./site-footer"
import { isCurrent, mainNav, sectionOf, sectionTree, type NavFolder, type NavPage } from "./site-nav"
import { SiteSearch } from "./site-search"
import { strings } from "./strings"

/**
 * The site stands in PenguinHarness's own window: the sidebar on the window's grey, the page beside it
 * under one thin row. Every place and every page of the site is in that one sidebar, as the app has its
 * places and then its folders of chats.
 */
export function SiteShell() {
  const [searching, setSearching] = React.useState(false)
  const [open, setOpen] = useKeptOpen(useLocation().pathname === "/")
  const page = usePageFold(open)
  const search = () => setSearching(true)
  return (
    <SidebarProvider
      open={open}
      onOpenChange={setOpen}
      style={{ "--sidebar-width": "18rem", "--sidebar-width-icon": "calc(var(--spacing) * 10.5)" } as React.CSSProperties}
    >
      <AppShell variant="panes" className="[--shell-row:--spacing(12)] md:pointer-fine:[--shell-row:--spacing(9)]">
        <AppShellSkipLink target={PAGE_ID} />
        <AppShellBody className="kit-site-body">
          <AppShellSurface />
          <Sidebar collapsible="icon" layout="expanded">
            <SidebarColumn>
              <SiteSidebar onSearch={search} />
            </SidebarColumn>
          </Sidebar>
          <AppShellSurface whole />
          <FoldButton />
          {/* As wide in both states (app.css); an open sidebar stands over the room that is kept here. */}
          <SidebarInset ref={page} render={<div />} className="kit-site-page">
            <Page onSearch={search} />
          </SidebarInset>
        </AppShellBody>
      </AppShell>
      <SiteSearch open={searching} onOpenChange={setSearching} />
    </SidebarProvider>
  )
}

/**
 * Whether the sidebar is open, kept for the next visit. Until the reader has said, it is folded on the
 * home page, which shows apps in their own size, and open everywhere else.
 */
function useKeptOpen(home: boolean) {
  const [said, setSaid] = React.useState(() => {
    try {
      return localStorage.getItem("kit-sidebar")
    } catch {
      return null
    }
  })
  const keep = React.useCallback((next: boolean) => {
    setSaid(next ? "open" : "folded")
    try {
      localStorage.setItem("kit-sidebar", next ? "open" : "folded")
    } catch {
      /* storage can be unavailable; the choice then lasts for this visit only */
    }
  }, [])
  return [said ? said === "open" : !home, keep] as const
}

/** Stays in its place while the sidebar folds. A phone has it in the page's bar. */
function FoldButton() {
  const { lang } = usePrefs()
  const label = strings[lang].fold[useSidebar().state === "expanded" ? 0 : 1]
  return (
    <div className="absolute start-0 top-0 z-raised hidden h-(--shell-row) items-center ps-2.5 md:flex">
      <Tooltip>
        <TooltipTrigger render={<SidebarTrigger aria-label={label} className="not-hover:aria-expanded:bg-transparent" />}>
          <NavIcon icon={PanelRightIcon} style={{ scale: "-1 1" }} />
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    </div>
  )
}

/* MARK: The sidebar */

function SiteSidebar({ onSearch }: { onSearch: () => void }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const { pathname } = useLocation()
  const { state, isMobile } = useSidebar()
  const folded = state === "collapsed" && !isMobile
  const section = sectionOf(pathname)
  const shown = section ?? "components"
  const home = pathname === "/"
  return (
    <>
      {/* Folded, the sidebar has its preferences over the foot: in a low window the places scroll above them. */}
      <SidebarHeader className={cn("pb-0 md:pt-0", folded && "no-scrollbar min-h-0 shrink justify-start overflow-y-auto")}>
        <nav aria-label={t.mainNav}>
          <SidebarMenu compact>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="compact"
                icon={<Logo className="size-4.5" />}
                tooltip={t.nav.home}
                isActive={home}
                render={<Link to="/" aria-current={home ? "page" : undefined} />}
              >
                <span className="font-medium">{t.siteName}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton size="compact" icon={<NavIcon icon={SearchIcon} />} tooltip={t.search} aria-keyshortcuts="Meta+K Control+K" onClick={onSearch}>
                <span className="min-w-0 flex-1 truncate">{t.searchRow}</span>
                <KbdGroup aria-hidden className="max-md:hidden">
                  {formatHotkey("mod+k").map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </KbdGroup>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {mainNav(lang).map((n) => {
              // The page's own row in the list below is the one that is lit, unless that list is away.
              const here = pathname === n.to && !lists(n.key)
              const active = here || (folded && section === n.key)
              return (
                <SidebarMenuItem key={n.to}>
                  <SidebarMenuButton
                    size="compact"
                    icon={<NavIcon icon={n.icon} color={n.color} />}
                    tooltip={n.label}
                    isActive={active}
                    render={<Link to={n.to} aria-current={pathname === n.to ? "page" : section === n.key ? "true" : undefined} onPointerEnter={() => ahead(n.to, lang)} />}
                  >
                    {/* The place that holds the open page, whose own row in the list is the one that is lit. */}
                    <span className={cn("min-w-0 flex-1 truncate", section === n.key ? "font-semibold" : section && "text-sidebar-foreground/80")}>{n.label}</span>
                    {n.count ? <span className="text-xs text-muted-foreground">{n.count}</span> : null}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )
            })}
          </SidebarMenu>
        </nav>
      </SidebarHeader>
      {/* A list that goes on ends at a plain edge: the kit's fade takes its size from here. */}
      <SidebarContent className={cn("gap-0 [--scroll-fade-size:0px]", folded && "min-h-26")}>
        <SidebarOpenOnly list>
          <nav aria-label={t.nav[shown]}>
            <PageTree key={shown} section={shown} />
          </nav>
        </SidebarOpenOnly>
      </SidebarContent>
      <SiteFoot />
    </>
  )
}

/** The places whose own page is a row of the list under them. */
const lists = (key: string) => key !== "components"

function PageTree({ section }: { section: Parameters<typeof sectionTree>[0] }) {
  const { lang } = usePrefs()
  const { pathname } = useLocation()
  const { pages, folders } = sectionTree(section, lang)
  const root = React.useRef<HTMLDivElement>(null)
  // A page opened from elsewhere (the search, a link) has its row in view.
  React.useEffect(() => {
    const row = root.current?.querySelector('[aria-current="page"]')
    const list = root.current?.parentElement?.closest('[data-slot="sidebar-content"]')
    if (!row || !list) return
    const [at, box] = [row.getBoundingClientRect(), list.getBoundingClientRect()]
    // The row keeps the height of the two heads clear above it, also in a low window.
    const heads = parseFloat(getComputedStyle(row).scrollMarginTop)
    if (at.top < box.top + heads || at.bottom > box.bottom) list.scrollTop += at.top - box.top - heads - Math.max(0, (box.height - heads - at.height) / 2)
  }, [pathname])
  return (
    <SidebarGroup ref={root} className="pt-0 pb-4 [--list-head:--spacing(9.5)]">
      {/* The place, and the folder a page is in, stay over the pages that scroll past, as in the app. */}
      <div className={cn(HEAD, "top-0 z-sticky-head pt-1.5")}>
        <SidebarGroupLabel render={<h2 />}>{strings[lang].nav[section]}</SidebarGroupLabel>
      </div>
      {pages.length ? (
        <SidebarGroupContent>
          <PageRows pages={pages} />
        </SidebarGroupContent>
      ) : null}
      {folders.map((f) => (
        <Folder key={f.id} folder={f} few={folders.length < 6} />
      ))}
    </SidebarGroup>
  )
}

/** A page is loaded while the pointer is on the way to it. One that fails is asked for again by the press. */
const ahead = (to: string, lang: Lang) => void preload(to, lang).catch(() => undefined)

const HEAD = "sticky -mx-2 bg-sidebar px-2"

function PageRows({ pages }: { pages: NavPage[] }) {
  const { pathname } = useLocation()
  const { lang } = usePrefs()
  return (
    <SidebarMenu compact indicator>
      {pages.map((p) => {
        const here = isCurrent(p, pathname)
        return (
          <SidebarMenuItem key={p.to}>
            <SidebarMenuButton size="compact" icon={null} className="scroll-mt-19" isActive={here} render={<Link to={p.to} aria-current={here ? "page" : undefined} onPointerEnter={() => ahead(p.to, lang)} />}>
              <span className={cn("min-w-0 flex-1 truncate", !here && "text-sidebar-foreground/80")}>{p.title}</span>
              {p.count ? <span className="text-xs text-muted-foreground">{p.count}</span> : null}
            </SidebarMenuButton>
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

/** A few folders stand open; of many, the one the page is in, and what the reader opens. */
function Folder({ folder, few }: { folder: NavFolder; few: boolean }) {
  const { pathname } = useLocation()
  const holds = folder.pages.some((p) => isCurrent(p, pathname))
  const [open, setOpen] = React.useState(few || holds)
  React.useEffect(() => {
    if (holds) setOpen(true)
  }, [holds])
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className={cn(HEAD, "kit-list-head top-(--list-head) z-sticky")}>
        <SidebarMenu>
          <SidebarMenuItem>
            <CollapsibleTrigger render={<SidebarMenuButton size="compact" icon={<NavIcon icon={open ? FolderOpenIcon : FolderIcon} />} />}>
              <span className="min-w-0 flex-1 truncate">{folder.title}</span>
              <span className="text-xs text-muted-foreground">{folder.pages.length}</span>
            </CollapsibleTrigger>
          </SidebarMenuItem>
        </SidebarMenu>
      </div>
      <CollapsibleContent>
        <SidebarGroupContent className="py-0.5">
          <PageRows pages={folder.pages} />
        </SidebarGroupContent>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** GitHub, and how the site itself is shown: its language, its theme, light or dark. */
function SiteFoot() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <SidebarFooter className="relative">
      <SidebarRailOnly className="absolute start-2 bottom-full w-[calc(var(--sidebar-width-icon)-(--spacing(4)))]">
        <div className="flex flex-col items-center gap-1 pb-1">
          <Preferences side="right" />
        </div>
      </SidebarRailOnly>
      <SidebarSplitRow className="text-muted-foreground [--sidebar-row-actions:--spacing(24)]" actions={<Preferences side="top" />}>
        <SidebarMenuButton
          size="compact"
          className="text-sidebar-foreground"
          icon={brandMark("GitHub")}
          tooltip={t.github}
          render={<a href={KIT_SOURCE} target="_blank" rel="noreferrer" />}
        >
          <span>{t.github}</span>
        </SidebarMenuButton>
      </SidebarSplitRow>
    </SidebarFooter>
  )
}

function Preferences({ side }: { side: "top" | "right" }) {
  const { lang, setLang, mode, setMode, look, setLook } = usePrefs()
  const t = strings[lang]
  const isDark = document.documentElement.classList.contains("dark")
  return (
    <>
      <Tooltip>
        <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.language} onClick={() => setLang(lang === "zh" ? "en" : "zh")} />}>
          <NavIcon icon={LanguagesIcon} />
        </TooltipTrigger>
        <TooltipContent side={side}>{t.language}</TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.look} data-look={look} />} />}>
            <NavIcon icon={PaletteIcon} />
          </TooltipTrigger>
          <TooltipContent side={side}>{t.look}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent side={side} align="end">
          <DropdownMenuRadioGroup value={look} onValueChange={(v) => setLook(v as Look)}>
            <DropdownMenuRadioItem value="product">{t.lookProduct}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="kit">{t.lookKit}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={t.toggleMode} data-mode={mode} onClick={() => setMode(isDark ? "light" : "dark")} />}
        >
          <NavIcon icon={isDark ? SunIcon : MoonIcon} />
        </TooltipTrigger>
        <TooltipContent side={side}>{t.toggleMode}</TooltipContent>
      </Tooltip>
    </>
  )
}

/* MARK: The page */

const BarContext = React.createContext<HTMLElement | null>(null)

/** What a page puts at the end of the thin row over it: its own actions. */
export function PageBarActions({ children }: { children: React.ReactNode }) {
  const bar = React.useContext(BarContext)
  return bar ? createPortal(children, bar) : null
}

function Page({ onSearch }: { onSearch: () => void }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const [bar, setBar] = React.useState<HTMLElement | null>(null)
  const { pathname } = useLocation()
  usePageScroll()
  return (
    <>
      {/* The room beside the sidebar is set on the bar and on the page's box themselves: a variable they
          inherit would have the whole page styled anew by a press. */}
      <header
        // Folded, the row's words start after the fold button, which reaches past the column of icons.
        className="kit-site-bar @container/bar flex h-(--shell-row) shrink-0 items-center gap-1 max-md:border-b max-md:px-3 md:ps-3 md:pe-4 md:data-[beside=sidebar]:ps-[calc(var(--sidebar-width)-var(--sidebar-width-icon)+--spacing(4))]"
      >
        <SidebarTrigger aria-label={t.menu} className="md:hidden">
          <NavIcon icon={PanelRightIcon} style={{ scale: "-1 1" }} />
        </SidebarTrigger>
        <Where />
        <div className="ms-auto flex shrink-0 items-center gap-1">
          <div ref={setBar} className="contents" />
          <Button variant="ghost" size="icon-sm" aria-label={t.search} className="md:hidden" onClick={onSearch}>
            <NavIcon icon={SearchIcon} />
          </Button>
        </div>
      </header>
      <BarContext.Provider value={bar}>
        <main id={PAGE_ID} tabIndex={-1} aria-label={pageTitle(pathname, lang) ?? t.siteName} data-pane-scroller className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none md:data-[beside=sidebar]:ps-[calc(var(--sidebar-width)-var(--sidebar-width-icon))]">
          {/* The footer comes with the page: alone, it would stand at the top and be pushed down. */}
          <LoadBoundary>
            <React.Suspense fallback={<OnItsWay />}>
              <div className="flex min-h-full flex-col">
                <Outlet />
                <SiteFooter />
              </div>
            </React.Suspense>
          </LoadBoundary>
        </main>
      </BarContext.Provider>
    </>
  )
}

/** What stands in a page's place on a slow line, once the site itself is there. */
function OnItsWay() {
  return (
    <div aria-hidden className="mx-auto flex w-full max-w-[40rem] flex-col gap-4 px-(--site-page-px) pt-(--site-page-pt)">
      <Skeleton className="h-9 w-2/5" />
      <Skeleton className="h-5 w-4/5" />
      <Skeleton className="mt-4 h-72" />
    </div>
  )
}

/** Where the open page is: its place, then its name; the name alone where the two have no room. */
function Where() {
  const { lang } = usePrefs()
  const { pathname } = useLocation()
  const { open, isMobile } = useSidebar()
  const section = mainNav(lang).find((n) => n.key === sectionOf(pathname))
  // The home page's name is in the sidebar; the row says it where that is away.
  if (!section) return open && !isMobile ? null : <span className="truncate text-sm font-medium">{strings[lang].siteName}</span>
  const title = pageTitle(pathname, lang)?.replace(` – ${section.label}`, "")
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        <BreadcrumbItem className={pathname === section.to ? undefined : "@max-xs/bar:hidden"}>
          {pathname === section.to ? <BreadcrumbPage>{section.label}</BreadcrumbPage> : <BreadcrumbLink render={<Link to={section.to} />}>{section.label}</BreadcrumbLink>}
        </BreadcrumbItem>
        {pathname === section.to ? null : (
          <>
            <BreadcrumbSeparator className="@max-xs/bar:hidden" />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
