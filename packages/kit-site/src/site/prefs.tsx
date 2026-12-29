import * as React from "react"
import { KitProvider } from "@prismshadow/penguin-kit"
import { applyThemeAttributes } from "@prismshadow/penguin-kit/boot"
import { INITIAL_THEME_ID } from "@prismshadow/penguin-kit/themes"

export type Mode = "light" | "dark" | "system"
export type Lang = "zh" | "en"
/** `product`: the kit under the theme the Web App starts in. `kit`: the kit's own tokens alone. */
export type Look = "product" | "kit"

/** The BCP 47 tag for the site language, as set on <html lang>. */
export function htmlLang(lang: Lang) {
  return lang === "zh" ? "zh-CN" : "en"
}

interface Prefs {
  mode: Mode
  lang: Lang
  look: Look
  /** Swap demo data for the worst case (long, unbreakable, empty, CJK, huge numbers). */
  worst: boolean
  setMode: (mode: Mode) => void
  setLang: (lang: Lang) => void
  setLook: (look: Look) => void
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

/** The theme's attributes as the Web App writes them, or none (index.html does it before the first paint). */
function applyLook(look: Look) {
  const root = document.documentElement
  if (look === "product") return applyThemeAttributes(root, { themeId: INITIAL_THEME_ID })
  delete root.dataset.theme
  delete root.dataset.themeBase
}

/** The language the site starts in. With nothing chosen yet, it speaks the browser's. */
export const startLang = () => read<Lang>("lang", navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en")

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = React.useState<Mode>(() => read("mode", "system"))
  const [lang, setLangState] = React.useState<Lang>(startLang)
  const [look, setLookState] = React.useState<Look>(() => (read<string>("look", "product") === "kit" ? "kit" : "product"))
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

  // Before the paint, so parts that read the tokens in an effect of their own see the new ones.
  React.useLayoutEffect(() => applyLook(look), [look])

  const value = React.useMemo<Prefs>(
    () => ({
      mode,
      lang,
      look,
      worst,
      setMode: (m) => {
        save("mode", m)
        setModeState(m)
      },
      setLang: (l) => {
        save("lang", l)
        // The page stands as it is until its text in the other language is there.
        React.startTransition(() => setLangState(l))
      },
      setLook: (l) => {
        save("look", l)
        setLookState(l)
      },
    }),
    [mode, lang, look, worst]
  )
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>
}

export function usePrefs(): Prefs {
  const prefs = React.useContext(PrefsContext)
  if (!prefs) throw new Error("usePrefs outside PrefsProvider")
  return prefs
}

/** The query a framed page of the site opens with, so it shows what the page around it shows. */
export function frameQuery({ mode, lang, look, worst }: Prefs, more?: Record<string, string>) {
  return new URLSearchParams({ ...more, mode, lang, look, ...(worst ? { worst: "1" } : {}) })
}

/** Speaks the kit's own strings (Close, Loading, …) in the site's language. */
export function PrefsKitProvider({ children }: { children: React.ReactNode }) {
  const { lang } = usePrefs()
  return <KitProvider locale={lang}>{children}</KitProvider>
}
