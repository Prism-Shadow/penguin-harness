import "./app.css"

import * as React from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router"
import { TooltipProvider } from "@prismshadow/penguin-kit"

import { AgentAppView } from "./pages/agent-app"
import { BlocksPage, BlockView } from "./pages/blocks"
import { ChartsPage } from "./pages/charts"
import { ComponentsIndex } from "./pages/components-index"
import { DesignPage } from "./pages/design-page"
import { DocsPage } from "./pages/docs-page"
import { GalleryIndex, GallerySurface } from "./pages/gallery"
import { HomePage } from "./pages/home"
import { PatternsIndex } from "./pages/patterns-index"
import { ExampleView, isBlockExample, SiteToaster } from "./site/component-preview"
import { DocumentTitle } from "./site/document-title"
import { NotFound } from "./site/not-found"
import { PrefsKitProvider, PrefsProvider } from "./site/prefs"
import { SiteShell } from "./site/site-shell"
import { StressIndex, StressRoute } from "./site/stress"

/** An old top-level page that moved into Design: keeps the query (?mode, ?lang) and the #hash. */
function Moved({ to }: { to: string }) {
  const { search, hash } = useLocation()
  const [path, toHash] = to.split("#")
  return <Navigate replace to={{ pathname: path, search, hash: hash || (toHash ? `#${toHash}` : "") }} />
}

function ViewPage() {
  const { name = "" } = useParams()
  // The frame is a page of its own, so it gets an h1 (hidden: the demo is what is shown).
  const heading = <h1 className="sr-only">{name.replace(/-/g, " ")}</h1>
  // A block (a whole app shell) fills the frame edge to edge, as in ui.shadcn.com's view route. It
  // brings its own <main> (SidebarInset), so the heading sits in a banner instead.
  if (isBlockExample(name)) {
    return (
      <div className="bg-background min-h-svh" data-view={name}>
        <header className="sr-only">{heading}</header>
        <ExampleView name={name} />
      </div>
    )
  }
  return (
    <main className="flex min-h-svh items-center justify-center p-10" data-view={name}>
      {heading}
      <ExampleView name={name} />
    </main>
  )
}

function App() {
  return (
    <PrefsProvider>
      <PrefsKitProvider>
      <TooltipProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <DocumentTitle />
          <Routes>
            <Route path="/view/:name" element={<ViewPage />} />
            <Route path="/view/blocks/:name" element={<BlockView />} />
            <Route path="/view/apps/:name" element={<AgentAppView />} />
            <Route path="/stress" element={<StressIndex />} />
            <Route path="/stress/:name" element={<StressRoute />} />
            <Route element={<SiteShell />}>
              <Route index element={<HomePage />} />
              <Route path="/tokens" element={<Moved to="/design/tokens" />} />
              <Route path="/motion" element={<Moved to="/design/motion" />} />
              <Route path="/blocks" element={<BlocksPage />} />
              <Route path="/blocks/:category" element={<BlocksPage />} />
              <Route path="/colors" element={<Moved to="/design/color#palette" />} />
              <Route path="/charts" element={<ChartsPage />} />
              <Route path="/charts/:type" element={<ChartsPage />} />
              <Route path="/gallery" element={<GalleryIndex />} />
              <Route path="/gallery/:id" element={<GallerySurface />} />
              <Route path="/design" element={<DesignPage />} />
              <Route path="/design/:slug" element={<DesignPage />} />
              <Route path="/patterns" element={<PatternsIndex />} />
              <Route path="/patterns/:slug" element={<DocsPage kind="pattern" />} />
              <Route path="/docs" element={<DocsPage kind="doc" />} />
              <Route path="/docs/components" element={<ComponentsIndex />} />
              <Route path="/docs/components/:name" element={<DocsPage kind="component" />} />
              <Route path="/docs/:slug" element={<DocsPage kind="doc" />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <SiteToaster />
      </TooltipProvider>
      </PrefsKitProvider>
    </PrefsProvider>
  )
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
