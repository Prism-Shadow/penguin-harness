import * as React from "react"
import { PauseIcon, PlayIcon } from "lucide-react"
import { Button, Card, Tabs, TabsList, TabsTrigger, cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { AppScene, appScript } from "./scene-app"
import { FixScene, fixScript } from "./scene-fix"
import { ManyScene, manyScript } from "./scene-many"
import { useSpareTime } from "./parts"
import { lengthOf, useScript, type Script } from "./use-script"

type SceneProps = { step: number; go: (step: number) => void; lang: Lang; shown: boolean; playing: boolean; onReady: () => void; onHold: () => void }
/** `short` stands in the tab where the three whole titles have no room. */
const scenes: { id: string; title: Record<Lang, string>; short: Record<Lang, string>; script: Script; Scene: React.ComponentType<SceneProps> }[] = [
  { id: "app", title: { en: "An app an Agent wrote", zh: "Agent 写的应用" }, short: { en: "An app", zh: "应用" }, script: appScript, Scene: React.memo(AppScene) },
  { id: "many", title: { en: "Six at once", zh: "六个一起跑" }, short: { en: "Six at once", zh: "六个一起跑" }, script: manyScript, Scene: React.memo(ManyScene) },
  { id: "fix", title: { en: "One chat, start to finish", zh: "一次对话，从头到尾" }, short: { en: "One chat", zh: "一次对话" }, script: fixScript, Scene: React.memo(FixScene) },
]

const copy = {
  en: { pause: "Pause", play: "Play", scenes: "Scenes" },
  zh: { pause: "暂停", play: "播放", scenes: "场景" },
} satisfies Record<Lang, Record<string, string>>

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * The scenes, playing by themselves one after the other: while they are in sight, until the reader
 * pauses them. With reduced motion each stands at its end until it is asked to play. The stage has one
 * height, so nothing under it moves. All scenes stay in it, the ones that aren't shown at their first
 * step, under the one that is: the change is a fade and draws nothing anew. What can be pressed in a
 * scene is inert at its first step, so the hidden ones need nothing that would have them styled again.
 */
export function Stage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const root = React.useRef<HTMLDivElement>(null)
  const [scene, setScene] = React.useState(0)
  // The tab changes first, and the scenes in a task of their own right after it.
  const onStage = React.useDeferredValue(scene)
  const [wanted, setWanted] = React.useState(() => !still())
  // The first scene has its app to load; it plays when that is there, or after a while without it.
  const [ready, setReady] = React.useState(false)
  const onReady = React.useCallback(() => setReady(true), [])
  React.useEffect(() => {
    const timer = setTimeout(onReady, 6000)
    return () => clearTimeout(timer)
  }, [onReady])
  // The other scenes are made after that, in spare time.
  const there = 1 + useSpareTime(scenes.length - 1, ready)
  const playing = useInSight(root) && wanted && ready
  const atEnd = !wanted && still()
  const next = React.useCallback(() => setScene((n) => (n + 1) % scenes.length), [])
  return (
    <Card ref={root} role="group" aria-label={t.scenes} flush className="@container/stage gap-0" data-stage={scenes[scene].id} data-playing={playing || undefined}>
      <div className="flex h-12 items-center gap-2 border-b bg-sidebar ps-1.5 pe-2">
        <Tabs value={scenes[scene].id} onValueChange={(id) => setScene(scenes.findIndex((s) => s.id === id))} className="min-w-0 flex-1">
          <TabsList>
            {/* Every label stands whole: the title, a shorter one, and at the largest text on a phone a number. */}
            {scenes.map((s, i) => (
              <TabsTrigger key={s.id} value={s.id} aria-label={s.title[lang]}>
                <span className="@max-xl/stage:hidden">{s.title[lang]}</span>
                <span className="@max-3xs/stage:hidden @xl/stage:hidden">{s.short[lang]}</span>
                <span className="px-2 @3xs/stage:hidden">{i + 1}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button variant="ghost" size="sm" onClick={() => setWanted(!wanted)} className="shrink-0">
          {wanted ? <PauseIcon /> : <PlayIcon />}
          <span className="@max-xl/stage:sr-only">{wanted ? t.pause : t.play}</span>
        </Button>
      </div>
      <div className="relative h-[42rem] @xl/stage:h-[33rem]">
        {scenes.map((s, i) =>
          i < there || i === onStage ? (
            <Playing key={s.id} {...s} root={root} shown={i === onStage} playing={playing && i === onStage} lang={lang} atEnd={atEnd} onEnd={next} onReady={onReady} />
          ) : null
        )}
      </div>
    </Card>
  )
}

const Playing = React.memo(function Playing({
  script,
  Scene,
  root,
  shown,
  playing,
  lang,
  atEnd,
  onEnd,
  onReady,
}: {
  script: Script
  Scene: React.ComponentType<SceneProps>
  root: React.RefObject<HTMLElement | null>
  shown: boolean
  playing: boolean
  lang: Lang
  atEnd: boolean
  onEnd: () => void
  onReady: () => void
}) {
  // Whoever is trying something in the scene keeps it: it goes on when they have left it.
  const [held, setHeld] = React.useState(false)
  const hold = React.useCallback(() => setHeld(true), [])
  const ended = React.useRef(false)
  const [step, go] = useScript(script, playing && !held, () => {
    if (!root.current?.matches(":hover")) return onEnd()
    ended.current = true
    hold()
  })
  React.useEffect(() => {
    if (!held) return
    const el = root.current!
    const leave = () => (ended.current ? onEnd() : setHeld(false))
    el.addEventListener("pointerleave", leave)
    return () => el.removeEventListener("pointerleave", leave)
  }, [held, onEnd, root])
  // A finger leaves nothing: a stage scrolled away is let go too.
  if (held && !playing) setHeld(false)
  // Faded out, it goes back to its first step for the next time.
  React.useEffect(() => {
    if (shown) return
    const timer = setTimeout(() => {
      ended.current = false
      go(0)
    }, 600)
    return () => clearTimeout(timer)
  }, [shown, go])
  const at = atEnd ? script.length - 1 : step
  const layer = React.useRef<HTMLDivElement>(null)
  // A wheel turns, and a running line shimmers, only where it is seen and while the scene plays.
  React.useEffect(() => {
    for (const a of layer.current!.getAnimations({ subtree: true })) {
      if (!(a instanceof CSSAnimation) || !(a.effect instanceof KeyframeEffect) || a.effect.getTiming().iterations !== Infinity) continue
      const runs = playing && !a.effect.target?.parentElement?.closest("[aria-hidden=true]")
      if (runs && a.playState === "paused") a.play()
      else if (!runs && a.playState === "running") a.pause()
    }
  }, [playing, at, lang])
  return (
    <div
      ref={layer}
      aria-hidden={!shown}
      className={cn(
        "absolute inset-0 transition-opacity duration-(--duration-spring-effects-slow) contain-strict motion-reduce:transition-none",
        shown ? "z-raised" : "opacity-0"
      )}
    >
      <Progress script={script} step={at} playing={playing && !held} />
      <Scene step={at} go={go} lang={lang} shown={shown} playing={playing && !held} onReady={onReady} onHold={hold} />
    </div>
  )
})

/** How far the scene is: one line under the tabs, drawn by the compositor. */
function Progress({ script, step, playing }: { script: Script; step: number; playing: boolean }) {
  const bar = React.useRef<HTMLDivElement>(null)
  const line = React.useRef<Animation>(null)
  React.useLayoutEffect(() => {
    line.current = bar.current!.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: lengthOf(script), fill: "both" })
    line.current.pause()
    return () => line.current?.cancel()
  }, [script])
  React.useEffect(() => {
    if (playing) line.current?.play()
    else line.current?.pause()
  }, [playing])
  // An answer given early takes the scene ahead: the line goes with it.
  const before = React.useRef(step)
  React.useEffect(() => {
    if (step !== before.current && step !== before.current + 1) line.current!.currentTime = lengthOf(script.slice(0, step))
    before.current = step
  }, [script, step])
  return (
    <div aria-hidden className="absolute inset-x-0 -top-px z-raised h-0.5 overflow-hidden">
      <div ref={bar} className="h-full origin-left bg-foreground" />
    </div>
  )
}

/** Whether a good part of the stage is on screen and the page is the one being looked at. */
function useInSight(ref: React.RefObject<HTMLElement | null>) {
  const [seen, setSeen] = React.useState(false)
  const [awake, setAwake] = React.useState(() => !document.hidden)
  React.useEffect(() => {
    const eye = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: 0.25 })
    eye.observe(ref.current!)
    const wake = () => setAwake(!document.hidden)
    document.addEventListener("visibilitychange", wake)
    return () => {
      eye.disconnect()
      document.removeEventListener("visibilitychange", wake)
    }
  }, [ref])
  return seen && awake
}
