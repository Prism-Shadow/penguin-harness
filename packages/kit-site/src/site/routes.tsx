import * as React from "react"

import { keep, useKept } from "./keep"
import type { Lang } from "./prefs"

/**
 * The site's pages, each in a file of its own that is loaded when the page is opened. What a page
 * needs to be drawn whole (its text, its demos) is loaded with it, so it never grows as it is read.
 */
const files = {
  home: () => import("../pages/home").then((m) => m.HomePage),
  docs: () => import("../pages/docs-page").then((m) => m.DocsPage),
  components: () => import("../pages/components-index").then((m) => m.ComponentsIndex),
  patterns: () => import("../pages/patterns-index").then((m) => m.PatternsIndex),
  blocks: () => import("../pages/blocks").then((m) => m.BlocksPage),
  charts: () => import("../pages/charts").then((m) => m.ChartsPage),
  gallery: () => import("../pages/gallery").then((m) => m.GalleryIndex),
  surface: () => import("../pages/gallery").then((m) => m.GallerySurface),
  design: () => import("../pages/design-page").then((m) => m.DesignPage),
  demo: () => import("../pages/view").then((m) => m.ViewPage),
  block: () => import("../pages/view").then((m) => m.BlockView),
  app: () => import("../pages/agent-app").then((m) => m.AgentAppView),
  roast: () => import("../pages/roast-view").then((m) => m.RoastView),
  stresses: () => import("./stress").then((m) => m.StressIndex),
  stress: () => import("./stress").then((m) => m.StressRoute),
}
type File = keyof typeof files

/** A page by its file. */
export function Page<K extends File>({ of, ...props }: { of: K } & Omit<React.ComponentProps<Awaited<ReturnType<(typeof files)[K]>>>, "of">) {
  const Shown = useKept(`page:${of}`, files[of] as () => Promise<React.ComponentType<object>>)
  return <Shown {...props} />
}

/** Loads the page at an address with what it draws, before it is asked for. */
export async function preload(pathname: string, lang: Lang) {
  const [first, second, third] = pathname.split("/").filter(Boolean)
  const get = (file: File) => keep<unknown>(`page:${file}`, files[file])
  const text = async (file: File, kind: "component" | "doc" | "pattern" | "design", slug: string) => {
    const { loadPage } = await import("./registry")
    await Promise.all([get(file), loadPage(kind, slug, lang)])
  }
  if (!first) return get("home")
  if (first === "docs" && second === "components") return third ? text("docs", "component", third) : get("components")
  if (first === "docs") return text("docs", "doc", second ?? "index")
  if (first === "patterns") return second ? text("docs", "pattern", second) : get("patterns")
  if (first === "design") return text("design", "design", second ?? "index")
  if (first === "charts") {
    const [{ loadCharts }] = await Promise.all([import("./charts"), get("charts")])
    return loadCharts(second ?? "area", lang)
  }
  if (first === "blocks") return get("blocks")
  if (first === "gallery") return get(second ? "surface" : "gallery")
}
