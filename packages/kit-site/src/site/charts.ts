import type { ComponentType } from "react"

import { keep } from "./keep"
import type { Lang } from "./prefs"

interface ChartModule {
  default: ComponentType
  title?: string
  description?: string
}
const modules = import.meta.glob<ChartModule>("../charts/*.tsx")
const modulesZh = import.meta.glob<ChartModule>("../charts/*.tsx", { query: "?zh" })
const sources = import.meta.glob<string>("../charts/*.tsx", { query: "?raw", import: "default" })

const nameOf = (p: string) => p.replace(/^.*\//, "").replace(/\.tsx$/, "")
const isPlain = (n: string) => /-(default|simple)$/.test(n)

/** Every chart's file name; the file itself is loaded with the page of its type. */
export const chartNames = Object.keys(modules)
  .map(nameOf)
  // The plain chart of each type leads its grid, as on ui.shadcn.com; the variants follow by name.
  .sort((a, b) => Number(isPlain(b)) - Number(isPlain(a)) || a.localeCompare(b))

export interface Chart {
  name: string
  title: string
  Comp: ComponentType
}

/** The charts of one type, in the reader's language. */
export const loadCharts = (type: string, lang: Lang) =>
  keep(`charts:${type}:${lang}`, () =>
    Promise.all(
      chartNames
        .filter((n) => n.startsWith(`${type}-`))
        .map(async (name): Promise<Chart> => {
          const file = `../charts/${name}.tsx`
          const [en, shown] = await Promise.all([modules[file](), (lang === "zh" ? modulesZh : modules)[file]()])
          return { name, title: en.title ?? name, Comp: shown.default }
        })
    )
  )

export const loadChartSource = (name: string) => keep(`chart-source:${name}`, () => sources[`../charts/${name}.tsx`]())
