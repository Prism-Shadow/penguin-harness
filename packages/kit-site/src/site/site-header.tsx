import * as React from "react"
import { Link, NavLink, useLocation, useNavigate } from "react-router"
import { LanguagesIcon, MenuIcon, MoonIcon, SearchIcon, SunIcon } from "lucide-react"
import {
  Button,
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

import { DocsNav } from "./docs-sidebar"
import { usePrefs } from "./prefs"
import { components, docs } from "./registry"
import { strings } from "./strings"

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-5", className)}>
      <path
        d="M12 2.5c-3.6 0-6 2.9-6 6.9 0 1.6.3 3-.6 4.7-1 1.8-2.4 3.4-2.4 5.1 0 1.6 1.3 2.3 2.9 2.3h12.2c1.6 0 2.9-.7 2.9-2.3 0-1.7-1.4-3.3-2.4-5.1-.9-1.7-.6-3.1-.6-4.7 0-4-2.4-6.9-6-6.9Z"
        className="fill-foreground"
      />
      <path
        d="M12 8.2c-2 0-3.3 1.6-3.3 3.9 0 2.9.9 6.1.9 8.4h4.8c0-2.3.9-5.5.9-8.4 0-2.3-1.3-3.9-3.3-3.9Z"
        className="fill-background"
      />
      <path d="M9.6 6.3c.9-.5 1.6-.6 2.4-.6s1.5.1 2.4.6l-2.4 1.6Z" className="fill-brand" />
    </svg>
  )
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
      <Button
        variant="outline"
        className="text-muted-foreground w-full justify-start gap-2 font-normal sm:w-56"
        onClick={() => setOpen(true)}
      >
        <SearchIcon />
        <span className="truncate">{t.search}</span>
        <Kbd className="ml-auto">⌘K</Kbd>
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

export function SiteHeader() {
  const { lang, setLang, mode, setMode } = usePrefs()
  const { pathname } = useLocation()
  const t = strings[lang]
  const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark")
  const nav = [
    { to: "/docs", label: t.nav.docs },
    { to: "/docs/components", label: t.nav.components },
    { to: "/tokens", label: t.nav.tokens },
  ]

  return (
    <header className="bg-background sticky top-0 z-40 border-b">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-4 md:px-6">
        <Sheet>
          <SheetTrigger render={<Button variant="ghost" size="icon" className="lg:hidden" aria-label={t.menu} />}>
            <MenuIcon />
          </SheetTrigger>
          <SheetContent side="left" className="w-72 overflow-y-auto p-4">
            <SheetTitle className="sr-only">{t.menu}</SheetTitle>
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
                  isActive && !(n.to === "/docs" && pathname.startsWith("/docs/components"))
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
          <div className="hidden sm:block">
            <SearchCommand />
          </div>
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
