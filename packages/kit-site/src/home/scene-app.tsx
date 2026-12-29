import * as React from "react"
import { CodeBlock, CodeBlockContent, CodeBlockLine, Skeleton, cn, useHighlightedCode } from "@prismshadow/penguin-kit"

import { AGENT_APP_READY, AGENT_APP_RESET, loadAgentAppSource } from "../site/agent-apps"
import { frameQuery, type Lang, usePrefs } from "../site/prefs"
import { Arrives, Asked, Did, Hanging, Pointer, useSpareTime } from "./parts"
import { at, type Script } from "./use-script"

/** It opens on the finished app, has it used, and then shows the file behind it. */
export const appScript: Script = [
  ["open", 2600],
  ["reach1", 900],
  ["press1", 900],
  ["reach2", 800],
  ["press2", 800],
  ["reach3", 900],
  ["press3", 2800],
  ["ask", 1300],
  ["code", 5600],
  ["use", 5000],
]
const S = Object.fromEntries(appScript.map(([n]) => [n, at(appScript, n)]))

/** One finished app a language: the repair shop's words are Chinese, the meter's are in both. */
const apps = { zh: "repairs", en: "meter" } as const
/** What is pressed in it, by its label, and how many times. */
const presses: Record<Lang, [label: string, times: number][]> = {
  zh: [["弦调准了", 1], ["琴盒擦过", 1], ["修好了", 1]],
  en: [["Increase", 3], ["Increase", 2], ["Save", 1]],
}
const base = import.meta.env.BASE_URL.replace(/\/$/, "")

const copy = {
  en: {
    ask: "I read my electricity meter every day. Make me an app that shows how this month compares and what uses the most.",
    read: "Read",
    guide: "the kit’s guide",
    wrote: "Wrote",
    checked: "Looked at",
    looks: "the page",
    done: "It is ready. Enter today’s reading and press Save: the month follows.",
    show: "Show me the code.",
    file: (lines: number) => `It is one file, ${lines} lines, all from the kit. You can use the app right here.`,
    frame: "The app the Agent wrote",
  },
  zh: {
    ask: "我开琴行，修琴的单子总是记乱。做一个应用：今天要交哪件，谁来取，还差几步。",
    read: "读取",
    guide: "组件库的说明",
    wrote: "写出",
    checked: "查看",
    looks: "页面",
    done: "做好了。交件前的三项勾完，点「修好了」，琴就挪到「等人来取」。",
    show: "给我看看代码。",
    file: (lines: number) => `就这一个文件，${lines} 行，组件都来自组件库。应用在这一页里就能用，试试看。`,
    frame: "Agent 写的应用",
  },
} satisfies Record<Lang, unknown>

/**
 * An app an Agent wrote with this kit: the app itself, running, and the chat it came from. The hand
 * presses the app's own buttons, and the code is the app's own file.
 */
export function AppScene({ step, lang, shown, playing, onReady, onHold }: { step: number; lang: Lang; shown: boolean; playing: boolean; onReady: () => void; onHold: () => void }) {
  const source = useSource(apps[lang])
  const frame = React.useRef<HTMLIFrameElement>(null)
  const hand = useHand(frame, step, lang)
  // What was done in the app stays, as in any app. When nothing is left to press, it begins anew, out of sight.
  React.useEffect(() => {
    if (shown) return
    const timer = setTimeout(() => {
      const doc = frame.current?.contentDocument
      if (doc?.querySelector("[data-view-app]") && !presses[lang].every(([label]) => target(doc, label))) frame.current!.contentWindow!.dispatchEvent(new Event(AGENT_APP_RESET))
    }, 1500)
    return () => clearTimeout(timer)
  }, [shown, lang])
  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] @[40rem]/stage:grid-cols-[17rem_minmax(0,1fr)] @[40rem]/stage:grid-rows-1">
      <AppChat asked={step >= S.ask} answered={step >= S.code} lines={source.split("\n").length - 1} lang={lang} />
      <div className="relative min-h-0 overflow-hidden border-t bg-background @[40rem]/stage:border-s @[40rem]/stage:border-t-0">
        <AppFrame ref={frame} shown={shown} name={apps[lang]} title={copy[lang].frame} onReady={onReady} onHold={onHold} />
        <CodePane source={source} open={step === S.code} playing={playing} />
        <Pointer at={hand} press={step === S.press1 || step === S.press2 || step === S.press3} />
      </div>
    </div>
  )
}

const AppChat = React.memo(function AppChat({ asked, answered, lines, lang }: { asked: boolean; answered: boolean; lines: number; lang: Lang }) {
  const t = copy[lang]
  return (
    <>
      <div className="grid p-4 @[40rem]/stage:hidden">
        <Arrives here={!asked} className="[grid-area:1/1]">
          <Asked>{t.ask}</Asked>
        </Arrives>
        <Arrives here={asked} className="self-end [grid-area:1/1]">
          <Asked>{t.show}</Asked>
        </Arrives>
      </div>
      <Hanging upto={answered ? 4 : asked ? 3 : 2} className="@max-[40rem]/stage:hidden">
        <Asked>{t.ask}</Asked>
        <div className="flex flex-col gap-1.5">
          <Did status="success" title={t.read} target={t.guide} code={false} />
          <Did status="success" title={t.wrote} target="app.tsx" />
          <Did status="success" title={t.checked} target={t.looks} code={false} />
        </div>
        <p className="text-pretty">{t.done}</p>
        <Arrives here={asked}>
          <Asked>{t.show}</Asked>
        </Arrives>
        <Arrives here={answered}>
          <p className="text-pretty">{t.file(lines)}</p>
        </Arrives>
      </Hanging>
    </>
  )
})

/** The app's own control with this label: the first, where there are several. */
const target = (doc: Document | null | undefined, label: string) =>
  [...(doc?.querySelectorAll<HTMLElement>("label, button") ?? [])].find((el) => (el.getAttribute("aria-label") ?? el.textContent)?.trim() === label)

/** Where the hand is over the app; on a press step it presses the app's own button. */
function useHand(frame: React.RefObject<HTMLIFrameElement | null>, step: number, lang: Lang) {
  const [place, setPlace] = React.useState<{ x: number; y: number } | null>(null)
  React.useEffect(() => {
    const nth = [1, 2, 3].find((n) => step === S[`reach${n}`] || step === S[`press${n}`])
    if (!nth) return setPlace(null)
    const [label, times] = presses[lang][nth - 1]
    if (step === S[`reach${nth}`]) {
      const box = target(frame.current?.contentDocument, label)?.getBoundingClientRect()
      const room = frame.current!.clientHeight
      const scale = frame.current!.getBoundingClientRect().width / frame.current!.clientWidth
      // Somebody may have used the app in the meantime: what isn't there isn't pressed.
      return setPlace(box && box.height && box.bottom < room ? { x: (box.x + Math.min(box.width * 0.6, 60)) * scale, y: (box.y + box.height * 0.55) * scale } : null)
    }
    const timers = Array.from({ length: times }, (_, i) => setTimeout(() => press(target(frame.current?.contentDocument, label)), 90 + i * 170))
    return () => timers.forEach(clearTimeout)
  }, [frame, step, lang])
  return place
}

/** Presses a control for the hand. The focus stays where the reader has it. */
function press(el: HTMLElement | undefined) {
  const focused = document.activeElement
  const control = el?.querySelector<HTMLElement>("[role=checkbox]") ?? el
  control?.click()
  if (document.activeElement !== focused) (focused as HTMLElement | null)?.focus({ preventScroll: true })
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

const PIECE = 6
const LINES = 60

/** The file, over a part of the app: made ready in spare time, a few lines at once, and moved as one layer. */
const CodePane = React.memo(function CodePane({ source, open, playing }: { source: string; open: boolean; playing: boolean }) {
  // The part that draws, not its first lines of names and figures, and without the notes to our own checks.
  const shown = React.useMemo(
    () =>
      source
        .slice(source.lastIndexOf("\n  return (") + 1)
        .split("\n")
        .filter((line) => !line.includes("ui-allow"))
        .slice(0, LINES)
        .join("\n"),
    [source]
  )
  const lines = useHighlightedCode(shown, "tsx")
  const there = useSpareTime(Math.ceil(lines.length / PIECE), lines.length > 1)
  const file = React.useRef<HTMLDivElement>(null)
  const run = React.useRef<Animation>(null)
  React.useEffect(() => {
    const el = file.current!
    if (!open || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const down = el.parentElement!.clientHeight - el.offsetHeight
    run.current = el.animate([{ transform: "none" }, { transform: `translateY(${Math.min(0, down)}px)` }], { duration: 4400, delay: 700, easing: "ease-in-out", fill: "both" })
    // It stands where it came to until the pane is out of sight.
    return () => {
      const last = run.current
      setTimeout(() => last?.cancel(), 1000)
    }
  }, [open])
  React.useEffect(() => {
    if (run.current?.playState === "finished") return
    if (playing) run.current?.play()
    else run.current?.pause()
  }, [playing, open])
  return (
    // Moved by its style alone: a class or an attribute that turns has every word of the file styled again.
    <div
      aria-hidden
      inert
      style={{ transform: open ? "none" : "translateX(101%)" }}
      className="absolute inset-y-0 end-0 w-full overflow-hidden border-s bg-surface transition-transform duration-(--duration-spring-spatial-slow) ease-(--ease-spring-spatial-slow) motion-reduce:transition-none @[40rem]/stage:w-3/5"
    >
      <div ref={file}>
        <CodeBlock className="rounded-none">
          <CodeBlockContent>
            {Array.from({ length: there }, (_, i) => (
              <Piece key={i} lines={lines} from={i * PIECE} />
            ))}
          </CodeBlockContent>
        </CodeBlock>
      </div>
    </div>
  )
})

const Piece = React.memo(function Piece({ lines, from }: { lines: React.ReactNode[]; from: number }) {
  return lines.slice(from, from + PIECE).map((line, i) => <CodeBlockLine key={i}>{line}</CodeBlockLine>)
})

/** The app in a frame of its own, as the App Center opens it. */
const AppFrame = React.memo(function AppFrame({
  ref,
  name,
  title,
  shown,
  onReady,
  onHold,
}: {
  ref: React.RefObject<HTMLIFrameElement | null>
  name: string
  title: string
  shown: boolean
  onReady: () => void
  onHold: () => void
}) {
  const prefs = usePrefs()
  const src = `${base}/view/apps/${name}?${frameQuery(prefs)}`
  const [ready, setReady] = React.useState("")
  React.useEffect(() => {
    const frame = ref.current!
    const tell = () => {
      setReady(src)
      onReady()
      // Told by the reader's own hand and keys only: a press of ours is a click and no more.
      frame.contentWindow!.addEventListener("pointerdown", onHold)
      frame.contentWindow!.addEventListener("keydown", onHold)
    }
    frame.addEventListener(AGENT_APP_READY, tell)
    return () => frame.removeEventListener(AGENT_APP_READY, tell)
  }, [ref, src, onReady, onHold])
  const here = ready === src
  return (
    <>
      {here ? null : (
        <div className="absolute inset-0 grid gap-5 p-6 @[40rem]/stage:grid-cols-[2fr_3fr]">
          <Skeleton />
          <div className="grid gap-5 @max-[40rem]/stage:hidden">
            <Skeleton />
            <Skeleton />
          </div>
        </div>
      )}
      <iframe
        ref={ref}
        key={src}
        title={title}
        src={src}
        tabIndex={shown ? undefined : -1}
        className={cn(// A little smaller than life beside the chat, so that the whole of it is in sight.
          "relative block size-full origin-top-left transition-opacity duration-(--duration-spring-effects-default) @[40rem]/stage:h-[calc(100%/0.85)] @[40rem]/stage:w-[calc(100%/0.85)] @[40rem]/stage:scale-85", !here && "opacity-0")}
      />
    </>
  )
})
