import * as React from "react"
import { CodeBlock, CodeBlockContent, CodeBlockLine, cn, useHighlightedCode } from "@prismshadow/penguin-kit"

import { loadAgentAppSource } from "../site/agent-apps"
import { frameQuery, type Lang, usePrefs } from "../site/prefs"
import { Arrives, Asked, Did } from "./parts"
import { at, type Script } from "./use-script"

export const appScript: Script = [
  ["ask", 1000],
  ["read", 900],
  ["write", 4200],
  ["check", 1100],
  ["open", 900],
  ["use", 9000],
]
const S = Object.fromEntries(appScript.map(([n]) => [n, at(appScript, n)]))

/** One finished app a language: the repair shop's words are Chinese, the meter's are in both. */
const apps = { zh: "repairs", en: "meter" } as const
const base = import.meta.env.BASE_URL.replace(/\/$/, "")

const copy = {
  en: {
    ask: "I read my electricity meter every day. Make me an app that shows how this month compares and what uses the most.",
    read: "Read",
    guide: "the kit’s guide",
    wrote: "Wrote",
    checked: "Looked at",
    looks: "the page",
    done: "It is ready. Enter today’s reading, or pick a day in the chart. It runs right here, so go ahead.",
    frame: "The app the Agent wrote",
  },
  zh: {
    ask: "我开琴行，修琴的单子总是记乱。做一个应用：今天要交哪件，谁来取，还差几步。",
    read: "读取",
    guide: "组件库的说明",
    wrote: "写出",
    checked: "查看",
    looks: "页面",
    done: "做好了。在右边点「修好了」，琴就挪到「等人来取」。它就在这一页里运行，试试看。",
    frame: "Agent 写的应用",
  },
} satisfies Record<Lang, Record<string, string>>

/**
 * An app an Agent wrote with this kit, from the request to the app itself. The code that runs past is
 * the app's own file, and the app that opens is that file running.
 */
export function AppScene({ step, lang }: { step: number; lang: Lang }) {
  const t = copy[lang]
  const past = (name: string) => step >= S[name]
  const source = useSource(apps[lang])
  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[17rem_minmax(0,1fr)] md:grid-rows-1">
      <div className="flex min-h-0 flex-col gap-3 p-4 md:p-6">
        <Asked>{t.ask}</Asked>
        <div className="flex flex-col gap-1.5 max-md:hidden">
          <Arrives here={past("read")}>
            <Did status={past("write") ? "success" : "running"} title={t.read} target={t.guide} code={false} />
          </Arrives>
          <Arrives here={past("write")}>
            <Did status={past("check") ? "success" : "running"} title={t.wrote} target="app.tsx" />
          </Arrives>
          <Arrives here={past("check")}>
            <Did status={past("open") ? "success" : "running"} title={t.checked} target={t.looks} code={false} />
          </Arrives>
        </div>
        <Arrives here={past("open")} className="max-md:hidden">
          <p className="text-pretty">{t.done}</p>
        </Arrives>
      </div>
      <div className="relative min-h-0 overflow-hidden border-t bg-surface md:border-s md:border-t-0">
        <SourceRun source={source} running={past("write")} />
        <AppFrame name={apps[lang]} title={t.frame} load={past("write")} open={past("open")} />
      </div>
    </div>
  )
}

function useSource(name: string) {
  const [source, setSource] = React.useState("")
  React.useEffect(() => {
    let live = true
    loadAgentAppSource(name).then((text) => live && setSource(text ?? ""))
    return () => {
      live = false
    }
  }, [name])
  return source
}

/** The file, running past as it is written. One movement of one layer. */
const SourceRun = React.memo(function SourceRun({ source, running }: { source: string; running: boolean }) {
  // The part that draws, not its first lines of names and figures, and without the notes to our own checks.
  const shown = React.useMemo(
    () => source.slice(source.indexOf("\n  return (") + 1).split("\n").filter((line) => !line.includes("ui-allow")).slice(0, 125).join("\n"),
    [source]
  )
  const lines = useHighlightedCode(shown, "tsx")
  return (
    <div
      aria-hidden
      inert
      className={cn(
        "absolute inset-x-0 top-0 transition-opacity duration-(--duration-spring-effects-slow) motion-safe:data-running:animate-[home-write_4.6s_linear_both]",
        !running && "opacity-0"
      )}
      data-running={running || undefined}
    >
      <CodeBlock className="rounded-none">
        <CodeBlockContent>
          {lines.map((line, i) => (
            <CodeBlockLine key={i}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
      </CodeBlock>
    </div>
  )
})

/** The app in a frame of its own, as the App Center opens it. It loads while the code runs past. */
const AppFrame = React.memo(function AppFrame({ name, title, load, open }: { name: string; title: string; load: boolean; open: boolean }) {
  const prefs = usePrefs()
  const [asked, setAsked] = React.useState(load)
  React.useEffect(() => {
    if (load) setAsked(true)
  }, [load])
  if (!asked) return null
  return (
    <Arrives here={open} className="absolute inset-0 bg-background">
      <iframe key={name} title={title} src={`${base}/view/apps/${name}?${frameQuery(prefs)}`} className="block size-full" />
    </Arrives>
  )
})
