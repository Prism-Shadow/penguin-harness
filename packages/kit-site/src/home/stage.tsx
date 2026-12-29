import * as React from "react"
import { PauseIcon, PlayIcon } from "lucide-react"
import { Button, Card, Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { AppScene, appScript } from "./scene-app"
import { FixScene, fixScript } from "./scene-fix"
import { ManyScene, manyScript } from "./scene-many"
import { lengthOf, useScript, type Script } from "./use-script"

type SceneProps = { step: number; go: (step: number) => void; lang: Lang }
const scenes: { id: string; title: Record<Lang, string>; script: Script; Scene: React.ComponentType<SceneProps> }[] = [
  { id: "fix", title: { en: "One chat, start to finish", zh: "一次对话，从头到尾" }, script: fixScript, Scene: FixScene },
  { id: "many", title: { en: "Six at once", zh: "六个一起跑" }, script: manyScript, Scene: ManyScene },
  { id: "app", title: { en: "An app an Agent wrote", zh: "Agent 写的应用" }, script: appScript, Scene: AppScene },
]

const copy = {
  en: { pause: "Pause", play: "Play", scenes: "Scenes" },
  zh: { pause: "暂停", play: "播放", scenes: "场景" },
} satisfies Record<Lang, Record<string, string>>

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * The scenes, playing by themselves one after the other: while they are in sight, until the reader
 * pauses them. With reduced motion each stands at its end until it is asked to play. The stage has one
 * height, so nothing under it moves.
 */
export function Stage() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const root = React.useRef<HTMLDivElement>(null)
  const [scene, setScene] = React.useState(0)
  const [wanted, setWanted] = React.useState(() => !still())
  const inSight = useInSight(root)
  const [run, setRun] = React.useState(0)
  const show = (next: number) => {
    setScene(next)
    setRun((n) => n + 1)
  }
  const playing = wanted && inSight
  return (
    <Card ref={root} role="group" aria-label={t.scenes} flush className="gap-0" data-stage={scenes[scene].id} data-playing={playing || undefined}>
      <div className="flex h-12 items-center gap-2 border-b bg-sidebar ps-1.5 pe-2">
        <Tabs value={scenes[scene].id} onValueChange={(id) => show(scenes.findIndex((s) => s.id === id))} className="min-w-0 flex-1">
          <TabsList>
            {scenes.map((s) => (
              <TabsTrigger key={s.id} value={s.id}>
                {s.title[lang]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button variant="ghost" size="sm" onClick={() => setWanted(!wanted)} className="shrink-0">
          {wanted ? <PauseIcon /> : <PlayIcon />}
          <span className="max-sm:sr-only">{wanted ? t.pause : t.play}</span>
        </Button>
      </div>
      <Playing key={`${scene}-${run}`} {...scenes[scene]} root={root} playing={playing} lang={lang} atEnd={!wanted && still()} onEnd={() => show((scene + 1) % scenes.length)} />
    </Card>
  )
}

function Playing({
  script,
  Scene,
  root,
  playing,
  lang,
  atEnd,
  onEnd,
}: {
  script: Script
  Scene: React.ComponentType<SceneProps>
  root: React.RefObject<HTMLElement | null>
  playing: boolean
  lang: Lang
  atEnd: boolean
  onEnd: () => void
}) {
  const last = script.length - 1
  const [step, go] = useScript(script, playing, () => {
    // Whoever is trying something in the scene keeps it: it goes on when they have left it.
    const el = root.current
    if (el?.matches(":hover") || el?.querySelector("iframe:focus")) setHeld(true)
    else onEnd()
  })
  const [held, setHeld] = React.useState(false)
  React.useEffect(() => {
    if (!held) return
    const el = root.current
    el?.addEventListener("pointerleave", onEnd)
    return () => el?.removeEventListener("pointerleave", onEnd)
  }, [held, onEnd, root])
  const shown = atEnd ? last : step
  return (
    <>
      <Progress script={script} step={shown} playing={playing && !held} />
      <div className="h-[42rem] md:h-[33rem]">
        <Scene step={shown} go={go} lang={lang} />
      </div>
    </>
  )
}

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
    <div aria-hidden className="-mt-px h-0.5 overflow-hidden">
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
