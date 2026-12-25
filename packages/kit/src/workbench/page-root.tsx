/**
 * `react-dom/client` as a Workbench page gets it when it draws with the kit: the page's import map
 * names this module for it (scripts/build-workbench.mjs). What an app sets up once around the kit,
 * its language, its tooltips' shared delay, the toasts and the class its sheet starts from, stands
 * here, so a page is `createRoot(element).render(<App />)` and nothing else.
 *
 * The language is the page's own (`<html lang>`), which may change while the page is open, else the
 * app's around the frame.
 */
import { useSyncExternalStore, type ReactNode } from "react"
import {
  createRoot as createReactRoot,
  hydrateRoot as hydrateReactRoot,
  type HydrationOptions,
  type Root,
  type RootOptions,
} from "react-dom/client"
import { KitProvider, type KitLocale } from "../components/kit-provider"
import { Toaster } from "../components/toast"
import { TooltipProvider } from "../components/tooltip"
import { notePageBar } from "./page-bar"

document.documentElement.classList.add("style-penguin")
notePageBar()

function appLanguage(): string {
  try {
    return window.parent.document.documentElement.lang
  } catch {
    // Opened by itself, or in a page of another origin.
    return ""
  }
}

function pageLocale(): KitLocale {
  const language = document.documentElement.lang || appLanguage() || navigator.language
  return /^zh\b/i.test(language) ? "zh" : "en"
}

function onLanguageChange(changed: () => void) {
  const language = new MutationObserver(changed)
  language.observe(document.documentElement, { attributeFilter: ["lang"] })
  return () => language.disconnect()
}

/** One root shows the toasts, or each toast would be there once for every root of the page. */
let toasts: Root | undefined

function KitPage({ toaster, children }: { toaster: boolean; children?: ReactNode }) {
  const locale = useSyncExternalStore(onLanguageChange, pageLocale)
  return (
    <KitProvider locale={locale}>
      <TooltipProvider>
        {children}
        {toaster && <Toaster />}
      </TooltipProvider>
    </KitProvider>
  )
}

function withKit(root: Root): Root {
  toasts ??= root
  return {
    render: (children) => root.render(<KitPage toaster={toasts === root}>{children}</KitPage>),
    unmount: () => {
      if (toasts === root) toasts = undefined
      root.unmount()
    },
  }
}

export function createRoot(container: Element | DocumentFragment, options?: RootOptions): Root {
  return withKit(createReactRoot(container, options))
}

export function hydrateRoot(
  container: Element | Document,
  children: ReactNode,
  options?: HydrationOptions
): Root {
  return withKit(hydrateReactRoot(container, children, options))
}

export default { createRoot, hydrateRoot }
