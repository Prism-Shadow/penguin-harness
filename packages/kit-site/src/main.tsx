import "./app.css"

import * as React from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router"
import { TooltipProvider } from "@prismshadow/penguin-kit"

import { DocumentTitle } from "./site/document-title"
import { NotFound } from "./site/not-found"
import { focusPage } from "./site/page-scroller"
import { PrefsKitProvider, PrefsProvider, startLang } from "./site/prefs"
import { Page, preload } from "./site/routes"
import { SiteShell } from "./site/site-shell"
import { SiteToaster } from "./site/toaster"

/** An old top-level page that moved into Design: keeps the query (?mode, ?lang) and the #hash. */
function Moved({ to }: { to: string }) {
  const { search, hash } = useLocation()
  const [path, toHash] = to.split("#")
  return <Navigate replace to={{ pathname: path, search, hash: hash || (toHash ? `#${toHash}` : "") }} />
}

function App() {
  return (
    <PrefsProvider>
      <PrefsKitProvider>
      <TooltipProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <DocumentTitle />
          <React.Suspense>
          <Routes>
            <Route path="/view/:name" element={<Page of="demo" />} />
            <Route path="/view/roast" element={<Page of="roast" />} />
            <Route path="/view/blocks/:name" element={<Page of="block" />} />
            <Route path="/view/apps/:name" element={<Page of="app" />} />
            <Route path="/stress" element={<Page of="stresses" />} />
            <Route path="/stress/:name" element={<Page of="stress" />} />
            <Route element={<SiteShell />}>
              <Route index element={<Page of="home" />} />
              <Route path="/tokens" element={<Moved to="/design/tokens" />} />
              <Route path="/motion" element={<Moved to="/design/motion" />} />
              <Route path="/blocks" element={<Page of="blocks" />} />
              <Route path="/blocks/:category" element={<Page of="blocks" />} />
              <Route path="/colors" element={<Moved to="/design/color#palette" />} />
              <Route path="/charts" element={<Page of="charts" />} />
              <Route path="/charts/:type" element={<Page of="charts" />} />
              <Route path="/gallery" element={<Page of="gallery" />} />
              <Route path="/gallery/:id" element={<Page of="surface" />} />
              <Route path="/design" element={<Page of="design" />} />
              <Route path="/design/:slug" element={<Page of="design" />} />
              <Route path="/patterns" element={<Page of="patterns" />} />
              <Route path="/patterns/:slug" element={<Page of="docs" kind="pattern" />} />
              <Route path="/docs" element={<Page of="docs" kind="doc" />} />
              <Route path="/docs/components" element={<Page of="components" />} />
              <Route path="/docs/components/:name" element={<Page of="docs" kind="component" />} />
              <Route path="/docs/:slug" element={<Page of="docs" kind="doc" />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          </React.Suspense>
        </BrowserRouter>
        <SiteToaster />
      </TooltipProvider>
      </PrefsKitProvider>
    </PrefsProvider>
  )
}

/** After a new version went out, a page asked for from the old one is no longer there: the site starts again, once. */
addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("kit-restarted") ?? 0)
  if (Date.now() - last < 10_000) return
  event.preventDefault()
  sessionStorage.setItem("kit-restarted", String(Date.now()))
  location.reload()
})

/**
 * The first page is drawn once, with its text in it and in its own letters: both are waited for, and one
 * that takes long is shown as far as it is.
 */
const PATIENCE = { page: 4000, letters: 800 }
const within = (ms: number, what: Promise<unknown>) => Promise.race([what.catch(() => undefined), new Promise((done) => setTimeout(done, ms))])

async function start() {
  const root = document.getElementById("root")!
  await within(PATIENCE.page, preload(location.pathname.slice(import.meta.env.BASE_URL.length - 1), startLang()))
  // Whatever goes wrong with the letters, or in a browser that can't tell of them, the page is shown.
  try {
    root.style.visibility = "hidden"
    flushSync(() =>
      createRoot(root).render(
        <React.StrictMode>
          <App />
        </React.StrictMode>
      )
    )
    // Which slices of the font the page needs is known once it is laid out.
    root.getBoundingClientRect()
    if (document.fonts) await within(PATIENCE.letters, document.fonts.ready)
  } finally {
    root.style.visibility = ""
    document.getElementById("shape")?.remove()
  }
  // What is hidden takes no focus: the page had none so far.
  if (document.activeElement === document.body) focusPage()
  if (!document.fonts) return
  // The Latin letters in the weights and the faces a page uses, so the next one comes in them at once.
  const css = getComputedStyle(document.documentElement)
  for (const family of [getComputedStyle(document.body).fontFamily, css.getPropertyValue("--font-mono"), css.getPropertyValue("--font-heading")])
    for (const weight of [400, 500, 600]) if (family) void document.fonts.load(`${weight} 1em ${family}`, LATIN).catch(() => undefined)
}
const LATIN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?’“”·–—()/%$#@&+-…"
void start()
