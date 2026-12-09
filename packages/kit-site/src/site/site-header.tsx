import * as React from "react"
import { Link, NavLink, useLocation, useNavigate } from "react-router"
import { LanguagesIcon, MenuIcon, MoonIcon, SearchIcon, SunIcon } from "lucide-react"
import {
  Button,
  buttonVariants,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Kbd,
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
  cn,
} from "@prismshadow/penguin-kit"

import { blocks } from "./blocks"
import { DocsNav } from "./docs-sidebar"
import { usePrefs } from "./prefs"
import { components, docs } from "./registry"
import { strings } from "./strings"

/** The official PenguinHarness mark (the same file the app and the docs ship as public/penguin-logo.svg). */
export function Logo({ className }: { className?: string }) {
  return <img src="/penguin-logo.svg" alt="" aria-hidden className={cn("size-5 rounded-[5px]", className)} />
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
      {/* At phone width the box shrinks to its icon, as ui.shadcn.com's does. */}
      <Button
        variant="outline"
        aria-label={t.search}
        className="text-muted-foreground size-9 gap-2 px-0 font-normal sm:w-56 sm:justify-start sm:px-3"
        onClick={() => setOpen(true)}
      >
        <SearchIcon />
        <span className="hidden truncate sm:inline">{t.search}</span>
        <Kbd className="ml-auto hidden sm:inline-flex">⌘K</Kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title={t.search}>
        <CommandInput placeholder={t.search} />
        <CommandList>
          <CommandEmpty>{t.searchEmpty}</CommandEmpty>
          <CommandGroup heading={t.getStarted}>
            {docs.map((d) => (
              // Show the title the sidebar shows; index both, so either language finds the page.
              <CommandItem
                key={d.slug}
                value={`doc ${d.title} ${d.titleZh ?? ""}`}
                onSelect={() => go(d.slug === "index" ? "/docs" : `/docs/${d.slug}`)}
              >
                {lang === "zh" ? (d.titleZh ?? d.title) : d.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.pagesGroup}>
            {mainNav(lang)
              .filter((n) => !n.to.startsWith("/docs"))
              .map((n) => (
                <CommandItem key={n.to} value={`page ${n.label} ${n.to}`} onSelect={() => go(n.to)}>
                  {n.label}
                </CommandItem>
              ))}
            {blocks.map((b) => (
              <CommandItem key={b.name} value={`block ${b.name} ${b.meta.description.en}`} onSelect={() => go(`/blocks/${b.meta.category}#${b.name}`)}>
                {t.nav.blocks}: {b.name}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading={t.componentsGroup}>
            {components.map((c) => (
              <CommandItem
                key={c.slug}
                value={`component ${c.title}`}
                onSelect={() => go(`/docs/components/${c.slug}`)}
              >
                {c.title}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  )
}

export const GITHUB_URL = "https://github.com/mizorewww/penguin-harness"

/** The header's links, in ui.shadcn.com's order, with the kit's own pages after them. */
export function mainNav(lang: "en" | "zh") {
  const t = strings[lang]
  return [
    { to: "/docs", label: t.nav.docs },
    { to: "/docs/components", label: t.nav.components },
    { to: "/blocks", label: t.nav.blocks },
    { to: "/charts", label: t.nav.charts },
    { to: "/colors", label: t.nav.colors },
    { to: "/tokens", label: t.nav.tokens },
  ]
}

/** GitHub's mark (lucide dropped brand icons in 1.0). */
export function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3" />
    </svg>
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

  return (
    <header className="bg-background sticky top-0 z-40 border-b">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-4 md:px-6">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" className="lg:hidden" aria-label={t.menu} />}>
            <MenuIcon />
          </SheetTrigger>
          <SheetContent side="left" className="w-72 overflow-y-auto p-4">
            <SheetTitle className="sr-only">{t.menu}</SheetTitle>
            {/* As on ui.shadcn.com, the phone menu leads with the header's own links. */}
            <nav aria-label={t.mainNav} className="mb-6 flex flex-col gap-px">
              <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{t.menu}</h2>
              {[{ to: "/", label: t.nav.home }, ...nav].map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  onClick={() => setMenuOpen(false)}
                  className="hover:bg-accent/60 flex h-7 items-center rounded-md px-2 text-[13px]"
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            <DocsNav />
          </SheetContent>
        </Sheet>
        <Link to="/" className="mr-4 flex items-center gap-2">
          <Logo />
          <span className="font-heading text-[15px] font-semibold tracking-tight">{t.siteName}</span>
        </Link>
        <nav aria-label={t.mainNav} className="hidden items-center gap-0.5 lg:flex">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                cn(
                  "kit-nav-link relative rounded-md px-2.5 py-1.5 text-sm transition-colors",
                  // Docs owns every /docs page except the components section, which has its own tab.
                  (isActive || (n.to !== "/docs" && pathname.startsWith(`${n.to}/`))) &&
                    !(n.to === "/docs" && pathname.startsWith("/docs/components"))
                    ? "text-foreground after:bg-brand font-medium after:absolute after:inset-x-2.5 after:-bottom-[13px] after:h-0.5 after:rounded-full"
                    : "text-muted-foreground hover:text-foreground"
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <SearchCommand />
          {/* A link styled as a button (button.mdx, As Link): Button would give it role="button". */}
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            aria-label={t.github}
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <GitHubMark />
          </a>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t.language}
            onClick={() => setLang(lang === "zh" ? "en" : "zh")}
            title={lang === "zh" ? "English" : "中文"}
          >
            <LanguagesIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t.toggleMode}
            onClick={() => setMode(isDark ? "light" : "dark")}
            data-mode={mode}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </Button>
        </div>
      </div>
    </header>
  )
}
