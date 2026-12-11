import * as React from "react"
import { KitProvider } from "@prismshadow/penguin-kit"

export type Mode = "light" | "dark" | "system"
export type Lang = "zh" | "en"

/** The BCP 47 tag for the site language, as set on <html lang>. */
export function htmlLang(lang: Lang) {
  return lang === "zh" ? "zh-CN" : "en"
}

interface Prefs {
  mode: Mode
  lang: Lang
  /** Swap demo data for the worst case (long, unbreakable, empty, CJK, huge numbers). */
  worst: boolean
  setMode: (mode: Mode) => void
  setLang: (lang: Lang) => void
}

const PrefsContext = React.createContext<Prefs | null>(null)

function read<T extends string>(key: string, fallback: T): T {
  const q = new URLSearchParams(location.search).get(key)
  if (q) return q as T
  try {
    return (localStorage.getItem(`kit-${key}`) as T | null) ?? fallback
  } catch {
    return fallback
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(`kit-${key}`, value)
  } catch {
    /* storage can be unavailable; the choice then lasts for this page only */
  }
}

function applyMode(mode: Mode) {
  const dark =
    mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  document.documentElement.classList.toggle("dark", dark)
}

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = React.useState<Mode>(() => read("mode", "system"))
  // With nothing chosen yet, the site speaks the browser's language.
  const [lang, setLangState] = React.useState<Lang>(() => read("lang", navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en"))
  const worst = new URLSearchParams(location.search).get("worst") === "1"

  React.useEffect(() => {
    applyMode(mode)
    if (mode !== "system") return
    const mql = matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => applyMode("system")
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [mode])

  React.useEffect(() => {
    document.documentElement.lang = htmlLang(lang)
  }, [lang])

  const value = React.useMemo<Prefs>(
    () => ({
      mode,
      lang,
      worst,
      setMode: (m) => {
        save("mode", m)
        setModeState(m)
      },
      setLang: (l) => {
        save("lang", l)
        setLangState(l)
      },
    }),
    [mode, lang, worst]
  )
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>
}

export function usePrefs(): Prefs {
  const prefs = React.useContext(PrefsContext)
  if (!prefs) throw new Error("usePrefs outside PrefsProvider")
  return prefs
}

/** Speaks the kit's own strings (Close, Loading, …) in the site's language. */
export function PrefsKitProvider({ children }: { children: React.ReactNode }) {
  const { lang } = usePrefs()
  return <KitProvider locale={lang}>{children}</KitProvider>
}
