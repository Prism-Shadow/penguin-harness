import * as React from "react"
import { Link, NavLink, useLocation, useNavigate } from "react-router"
import { LanguagesIcon, MenuIcon, MoonIcon, PaletteIcon, SearchIcon, SunIcon } from "lucide-react"
import {
  Button,
  buttonVariants,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Kbd,
  KbdGroup,
  Separator,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit"

import { blocks, categoryTitles } from "./blocks"
import { brandMark } from "./brand-mark"
import { chartTypes } from "./chart-types"
import { componentZh } from "./component-zh"
import { DocsNav, SideGroup } from "./docs-sidebar"
import { designPages, designRoute } from "./design-pages"
import { DesignNav } from "./design-sidebar"
import { surfaceCopy, surfaceSequence } from "./gallery"
import { GalleryNav } from "./gallery-nav"
import { PatternsNav, patternTitle } from "./patterns-nav"
import { type Look, usePrefs } from "./prefs"
import { components, docs, patterns } from "./registry"
import { strings } from "./strings"

/**
 * The official PenguinHarness mark (the same file the app and the docs ship as public/penguin-logo.svg):
 * the penguin on a white rounded tile. On the light canvas the tile would vanish and leave a thin
 * 12px penguin, so the tile always carries a hairline: the mark is the same 20px rounded square in
 * both themes, and the wordmark starts the same distance from it.
 */
export function Logo({ className }: { className?: string }) {
  return <img src="/penguin-logo.svg" alt="" aria-hidden className={cn("ring-foreground/15 size-5 shrink-0 rounded-[5px] ring-1", className)} />
}

/**
 * The search menu's ranking. Items match on their names (keywords, both languages), never on the
 * value, which is only an id: a fuzzy match over "pattern …" let "area" find every pattern. Every
 * word typed must appear in a name; a name that starts with the query ranks first, then a word
 * that starts with it, then any other place.
 */
function searchScore(_value: string, search: string, keywords?: string[]) {
  const q = search.trim().toLowerCase()
  if (!q) return 1
  const names = (keywords ?? []).map((k) => k.toLowerCase()).filter(Boolean)
  const all = names.join(" ")
  if (!q.split(/\s+/).every((w) => all.includes(w))) return 0
  if (names.some((n) => n.startsWith(q))) return 1
  if (names.some((n) => n.includes(` ${q}`))) return 0.8
  return 0.5
}

function SearchCommand() {
  const { lang } = usePrefs()
  const t = strings[lang]
  const [open, setOpen] = React.useState(false)
  const navigate = useNavigate()

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const go = (to: string) => {
    setOpen(false)
    navigate(to)
  }

  return (
    <>
      {/* ui.shadcn.com's search: a filled muted box with no edge, 32px tall and 256px wide. At
          phone width it shrinks to a ghost icon like the header's other icons. From lg the nav
          links share the row, so until xl the box is 192px: at 1024 the English links, the
          wordmark and a 256px box do not fit on one line. */}
      <Button
        variant="ghost"
        size="icon"
        aria-keyshortcuts="Meta+K Control+K"
        className="sm:bg-secondary sm:hover:bg-accent sm:text-foreground sm:w-64 sm:shrink sm:justify-start sm:gap-2 sm:px-3 sm:pr-1.5 lg:w-48 xl:w-64"
        onClick={() => setOpen(true)}
      >
        <SearchIcon className="sm:text-muted-foreground" />
        {/* The label is the name at every width (sr-only at phone width, where the button is an
            icon), so the visible text and the accessible name are the same words (WCAG 2.5.3). */}
        <span className="sr-only sm:not-sr-only sm:truncate">{t.search}</span>
        {/* The shortcut is a hint, not part of the name: hidden from the accessibility tree so the
            visible label matches the accessible name (WCAG 2.5.3). It is announced by aria-keyshortcuts. */}
        <KbdGroup aria-hidden className="ml-auto hidden sm:inline-flex"><Kbd>⌘</Kbd><Kbd>K</Kbd></KbdGroup>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title={t.search}>
        <Command filter={searchScore}>
        <CommandInput placeholder={t.search} />
        <CommandList>
          <CommandEmpty>{t.searchEmpty}</CommandEmpty>
          <CommandGroup heading={t.getStarted}>
            {docs.map((d) => (
              // Show the title the sidebar shows; index both, so either language finds the page.
              <CommandItem
                key={d.slug}
                value={`doc:${d.slug}`}
                keywords={[d.title, d.titleZh ?? ""]}
                onSelect={() => go(d.slug === "index" ? "/docs" : `/docs/${d.slug}`)}
              >
                {lang === "zh" ? (d.titleZh ?? d.title) : d.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.designGroup}>
            {designPages.map((p) => (
              <CommandItem key={p.slug} value={`design:${p.slug}`} keywords={[p.title.en, p.title.zh]} onSelect={() => go(designRoute(p.slug))}>
                {p.title[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.nav.patterns}>
            <CommandItem value="pattern:overview" keywords={["Patterns", "模式", t.patternsOverview]} onSelect={() => go("/patterns")}>
              {t.patternsOverview}
            </CommandItem>
            {patterns.map((p) => (
              <CommandItem key={p.slug} value={`pattern:${p.slug}`} keywords={[p.title, p.titleZh ?? ""]} onSelect={() => go(`/patterns/${p.slug}`)}>
                {patternTitle(p, lang)}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.pagesGroup}>
            {mainNav(lang)
              .filter((n) => !n.to.startsWith("/docs") && n.to !== "/design" && n.to !== "/patterns")
              .map((n) => (
                <CommandItem key={n.to} value={`page:${n.to}`} keywords={[n.label, ...Object.values(strings).map((s) => s.nav[n.key])]} onSelect={() => go(n.to)}>
                  {n.label}
                </CommandItem>
              ))}
          </CommandGroup>
          <CommandGroup heading={t.componentsGroup}>
            {components.map((c) => (
              // The name is API and stays English; the Chinese word is indexed too, and shown beside
              // it in Chinese (DESIGN.md R13), so 对话框 finds Dialog.
              <CommandItem
                key={c.slug}
                value={`component:${c.slug}`}
                keywords={[c.title, componentZh[c.slug] ?? ""]}
                onSelect={() => go(`/docs/components/${c.slug}`)}
              >
                {c.title}
                {lang === "zh" && componentZh[c.slug] ? <span className="text-muted-foreground">{componentZh[c.slug]}</span> : null}
              </CommandItem>
            ))}
          </CommandGroup>
          {/* Blocks by what they show, in the page language; both languages are indexed. */}
          <CommandGroup heading={t.nav.blocks}>
            {blocks.map((b) => (
              <CommandItem
                key={b.name}
                value={`block:${b.name}`}
                // The block's own name too ("login", "landing hero"): the description may not say it.
                keywords={[b.name, b.name.replace(/-/g, " "), b.meta.description.en, b.meta.description.zh, categoryTitles[b.meta.category].en, categoryTitles[b.meta.category].zh]}
                onSelect={() => go(`/blocks/${b.meta.category}#${b.name}`)}
              >
                {b.meta.description[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.nav.gallery}>
            {surfaceSequence.map((s) => (
              <CommandItem
                key={s.id}
                value={`gallery:${s.id}`}
                keywords={[s.id, surfaceCopy[s.id].title.en, surfaceCopy[s.id].title.zh]}
                onSelect={() => go(`/gallery/${s.id}`)}
              >
                {surfaceCopy[s.id].title[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.nav.charts}>
            {chartTypes.map((c) => (
              <CommandItem key={c.id} value={`chart:${c.id}`} keywords={[c.label.en, c.label.zh]} onSelect={() => go(`/charts/${c.id}`)}>
                {c.label[lang]}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}

export const GITHUB_URL = "https://github.com/mizorewww/penguin-harness"

/**
 * The header's links, in ui.shadcn.com's order, with the kit's Design section last. Patterns, when
 * it lands, goes between Components and Blocks. Colors, tokens and motion are pages of Design.
 */
export function mainNav(lang: "en" | "zh"): { to: string; key: keyof (typeof strings)["en"]["nav"]; label: string }[] {
  const t = strings[lang]
  return [
    { to: "/docs", key: "docs", label: t.nav.docs },
    { to: "/docs/components", key: "components", label: t.nav.components },
    { to: "/patterns", key: "patterns", label: t.nav.patterns },
    { to: "/blocks", key: "blocks", label: t.nav.blocks },
    { to: "/charts", key: "charts", label: t.nav.charts },
    { to: "/gallery", key: "gallery", label: t.nav.gallery },
    { to: "/design", key: "design", label: t.nav.design },
  ]
}


/** An icon-only header control with a tooltip that reads the same as its accessible name. */
function HeaderTip({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children}>{icon}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** The look every page and preview is drawn in: the product's theme, or the kit without one. */
function LookMenu() {
  const { lang, look, setLook } = usePrefs()
  const t = strings[lang]
  return (
    <DropdownMenu>
      <HeaderTip label={t.look} icon={<PaletteIcon />}>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t.look} data-look={look} />} />
      </HeaderTip>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={look} onValueChange={(v) => setLook(v as Look)}>
          <DropdownMenuRadioItem value="product">{t.lookProduct}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="kit">{t.lookKit}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SiteHeader() {
  const { lang, setLang, mode, setMode } = usePrefs()
  const { pathname } = useLocation()
  const t = strings[lang]
  const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  const nav = mainNav(lang)
  // The phone menu closes when a link in it (header link or docs page) changes the route.
  const [menuOpen, setMenuOpen] = React.useState(false)
  React.useEffect(() => setMenuOpen(false), [pathname])
  // Once the page has scrolled, content passes under the bar: it then shows its edge.
  const [scrolled, setScrolled] = React.useState(false)
  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  return (
    // ui.shadcn.com's header: 64px (56px below md), full width with a 24px gutter. At the top of a
    // page it has no rule, as there; once the page scrolls it draws a hairline just under itself
    // (a pseudo-element, so the bar keeps its height and the sidebars' top-16 still meets it).
    <header
      data-scrolled={scrolled ? "" : undefined}
      className="bg-background after:bg-border sticky top-0 z-40 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-px after:opacity-0 after:transition-opacity data-scrolled:after:opacity-100"
    >
      <div className="flex h-14 items-center gap-2 px-6 md:h-16">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" className="-ml-2 lg:hidden" aria-label={t.menu} />}>
            <MenuIcon />
          </SheetTrigger>
          {/* The sheet is the scroller and its "more below" hint is the kit's (scroll-hint-b): the
              hint is told the sheet's padding, so its fade spans the sheet and ends on the bottom
              edge. gap-6 is the sidebar's own distance between groups. */}
          <SheetContent side="left" className="w-72 gap-6 p-4 [--scroll-hint-gap:--spacing(6)] [--scroll-hint-pad:--spacing(4)]">
            <SheetTitle className="sr-only">{t.menu}</SheetTitle>
            {/* As on ui.shadcn.com, the phone menu leads with the header's own links, as one more
                group of the sidebar under them (same label row, same rows). */}
            <nav aria-label={t.mainNav}>
              <SideGroup title={t.menu}>
                {[{ to: "/", label: t.nav.home }, ...nav].map((n) => (
                  <Link
                    key={n.to}
                    to={n.to}
                    onClick={() => setMenuOpen(false)}
                    className="hover:bg-accent flex min-h-[30px] w-fit max-w-full items-center rounded-md px-2 py-1.5 text-[0.8rem] leading-[calc(20/14)] font-medium transition-colors"
                  >
                    {n.label}
                  </Link>
                ))}
              </SideGroup>
            </nav>
            {pathname === "/design" || pathname.startsWith("/design/") ? (
              <DesignNav />
            ) : pathname.startsWith("/patterns") ? (
              <PatternsNav />
            ) : pathname.startsWith("/gallery") ? (
              <GalleryNav />
            ) : (
              <DocsNav />
            )}
          </SheetContent>
        </Sheet>
        {/* The wordmark never wraps or shrinks; the search box gives way instead. */}
        <Link to="/" className="mr-2 flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Logo />
          <span className="font-heading text-[15px] font-semibold tracking-tight">{t.siteName}</span>
        </Link>
        <nav aria-label={t.mainNav} className="hidden items-center lg:flex">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                cn(
                  // ui.shadcn.com's nav: ghost links, 32px tall, 14px medium ink. The current page is full
                  // ink; the others sit a step back (DESIGN.md: no underline, no marker).
                  "kit-nav-link hover:bg-accent flex h-8 items-center rounded-md px-2.5 text-sm font-medium transition-colors",
                  // Docs owns every /docs page except the components section, which has its own tab.
                  (isActive || (n.to !== "/docs" && pathname.startsWith(`${n.to}/`))) &&
                    !(n.to === "/docs" && pathname.startsWith("/docs/components"))
                    ? "text-foreground"
                    : "text-foreground/80 hover:text-foreground"
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <SearchCommand />
          {/* The kit's vertical separator stretches to its row; this one is 16px, centered on the icons. */}
          <Separator orientation="vertical" className="mx-1 hidden h-4! data-vertical:self-center sm:block" />
          {/* Each icon-only control says its name on hover too, in the same words as its accessible
              name (DESIGN.md §Iconography). */}
          <HeaderTip label={t.github} icon={brandMark("GitHub")}>
            {/* Not in a phone's bar, which has no room for a sixth control: the footer links it too. A link styled as a button (button.mdx, As Link): Button would give it role="button". */}
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label={t.github}
              className={buttonVariants({ variant: "ghost", size: "icon", className: "max-sm:hidden" })}
            />
          </HeaderTip>
          <HeaderTip label={t.language} icon={<LanguagesIcon />}>
            <Button variant="ghost" size="icon" aria-label={t.language} onClick={() => setLang(lang === "zh" ? "en" : "zh")} />
          </HeaderTip>
          <LookMenu />
          <HeaderTip label={t.toggleMode} icon={isDark ? <SunIcon /> : <MoonIcon />}>
            <Button variant="ghost" size="icon" aria-label={t.toggleMode} onClick={() => setMode(isDark ? "light" : "dark")} data-mode={mode} />
          </HeaderTip>
        </div>
      </div>
    </header>
  )
}
