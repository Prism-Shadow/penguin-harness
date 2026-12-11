import "./app.css"

import * as React from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router"
import { TooltipProvider } from "@prismshadow/penguin-kit"

import { BlocksPage, BlockView } from "./pages/blocks"
import { ChartsPage } from "./pages/charts"
import { ComponentsIndex } from "./pages/components-index"
import { DesignPage } from "./pages/design-page"
import { DocsPage } from "./pages/docs-page"
import { GalleryIndex, GallerySurface } from "./pages/gallery"
import { HomePage } from "./pages/home"
import { PatternsIndex } from "./pages/patterns-index"
import { ExampleView, isBlockExample, SiteToaster } from "./site/component-preview"
import { DesignSidebar } from "./site/design-sidebar"
import { DocsSidebar } from "./site/docs-sidebar"
import { DocumentTitle } from "./site/document-title"
import { GalleryNav } from "./site/gallery-nav"
import { NotFound } from "./site/not-found"
import { PatternsNav } from "./site/patterns-nav"
import { PrefsKitProvider, PrefsProvider } from "./site/prefs"
import { SiteFooter } from "./site/site-footer"
import { SiteHeader } from "./site/site-header"
import { StressIndex, StressRoute } from "./site/stress"

function SiteLayout() {
  return (
    <div className="flex min-h-svh flex-col">
      <SiteHeader />
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  )
}

/** ui.shadcn.com's docs layout: full width with an 8px edge, a 288px sidebar column flush left, then
 *  the page (its own 640px column and the table of contents). */
function DocsLayout() {
  return (
    <div className="flex flex-1 flex-col px-2">
      <div className="flex w-full flex-1 items-start lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
        <DocsSidebar />
        <Outlet />
      </div>
    </div>
  )
}

/** The Design section: the docs layout with the Design tree in the sidebar. */
function DesignLayout() {
  return (
    <div className="flex flex-1 flex-col px-2">
      <div className="flex w-full flex-1 items-start lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
        <DesignSidebar />
        <Outlet />
      </div>
    </div>
  )
}

/** The Patterns section: the docs layout with the patterns' own sidebar. */
function PatternsLayout() {
  return (
    <div className="flex flex-1 flex-col px-2">
      <div className="flex w-full flex-1 items-start lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
        <DocsSidebar>
          <PatternsNav />
        </DocsSidebar>
        <Outlet />
      </div>
    </div>
  )
}

/** The Gallery's surface pages: the docs layout with every surface in the sidebar. */
function GalleryLayout() {
  return (
    <div className="flex flex-1 flex-col px-2">
      <div className="flex w-full flex-1 items-start lg:grid lg:grid-cols-[18rem_minmax(0,1fr)]">
        <DocsSidebar>
          <GalleryNav />
        </DocsSidebar>
        <Outlet />
      </div>
    </div>
  )
}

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
            <Route path="/stress" element={<StressIndex />} />
            <Route path="/stress/:name" element={<StressRoute />} />
            <Route element={<SiteLayout />}>
              <Route index element={<HomePage />} />
              <Route path="/tokens" element={<Moved to="/design/tokens" />} />
              <Route path="/motion" element={<Moved to="/design/motion" />} />
              <Route path="/blocks" element={<BlocksPage />} />
              <Route path="/blocks/:category" element={<BlocksPage />} />
              <Route path="/colors" element={<Moved to="/design/color#palette" />} />
              <Route path="/charts" element={<ChartsPage />} />
              <Route path="/charts/:type" element={<ChartsPage />} />
              <Route path="/gallery" element={<GalleryIndex />} />
              <Route element={<GalleryLayout />}>
                <Route path="/gallery/:id" element={<GallerySurface />} />
              </Route>
              <Route element={<DesignLayout />}>
                <Route path="/design" element={<DesignPage />} />
                <Route path="/design/:slug" element={<DesignPage />} />
              </Route>
              <Route element={<PatternsLayout />}>
                <Route path="/patterns" element={<PatternsIndex />} />
                <Route path="/patterns/:slug" element={<DocsPage kind="pattern" />} />
              </Route>
              <Route element={<DocsLayout />}>
                <Route path="/docs" element={<DocsPage kind="doc" />} />
                <Route path="/docs/components" element={<ComponentsIndex />} />
                <Route path="/docs/components/:name" element={<DocsPage kind="component" />} />
                <Route path="/docs/:slug" element={<DocsPage kind="doc" />} />
              </Route>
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
