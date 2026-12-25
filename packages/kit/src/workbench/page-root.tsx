/**
 * `react-dom/client` as a Workbench page gets it when it draws with the kit: the page's import map
 * names this module for it (scripts/build-workbench.mjs). What an app sets up once around the kit,
 * its language, its tooltips' shared delay, the toasts, the question about unsaved edits and the
 * class its sheet starts from, stands here, so a page is `createRoot(element).render(<App />)` and
 * nothing else.
 *
 * The language is the page's own (`<html lang>`), which may change while the page is open, else the
 * app's around the frame.
 *
 * The app around the frame is told while a form has edits that aren't saved, so that it can ask
 * before it ends the page: a frame can't (packages/web/src/lib/frame-unsaved.ts).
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
import { UnsavedChangesPrompt } from "../components/unsaved-changes"
import { hasUnsaved, watchUnsaved } from "../lib/unsaved-changes"
import { notePageBar } from "./page-bar"

document.documentElement.classList.add("style-penguin")
notePageBar()

/** What the app around the frame was told last. */
let toldUnsaved = false

function tellUnsaved(unsaved: boolean) {
  if (unsaved === toldUnsaved || window.parent === window) return
  toldUnsaved = unsaved
  window.parent.postMessage({ type: "penguin:unsaved", unsaved }, "*")
}

watchUnsaved(() => tellUnsaved(hasUnsaved()))
// The frame may go on with another page, which has nothing of this one's.
window.addEventListener("pagehide", () => tellUnsaved(false))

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

/** One root shows the toasts and asks, or both would be there once for every root of the page. */
let first: Root | undefined

function KitPage({ isFirst, children }: { isFirst: boolean; children?: ReactNode }) {
  const locale = useSyncExternalStore(onLanguageChange, pageLocale)
  return (
    <KitProvider locale={locale}>
      <TooltipProvider>
        {children}
        {isFirst && <Toaster />}
        {isFirst && <UnsavedChangesPrompt />}
      </TooltipProvider>
    </KitProvider>
  )
}

function withKit(root: Root): Root {
  first ??= root
  return {
    render: (children) => root.render(<KitPage isFirst={first === root}>{children}</KitPage>),
    unmount: () => {
      if (first === root) first = undefined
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
