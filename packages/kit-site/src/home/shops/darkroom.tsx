// A darkroom timer for wet hands: nothing in it is white, it says nothing while the paper lies in a tray, and lights up when the paper has to move.
import * as React from "react"
import { AppTitleRow, Button, Progress, useKitLocale, type KitLocale } from "@prismshadow/penguin-kit"

import { useInSight } from "../shop"

const en = {
  name: "Darkroom",
  print: "Print 7 of 12",
  trays: ["Developer", "Stop", "Fixer", "Water"],
  move: ["", "Into the stop", "Into the fixer", "Into the water", "Hang it up"],
  moved: "It’s in",
  next: "Next sheet",
  sooner: "− 10 s",
  longer: "+ 10 s",
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "暗房",
    print: "第 7 张，共 12 张",
    trays: ["显影", "停影", "定影", "水洗"],
    move: ["", "放进停影盘", "放进定影盘", "放进水里", "挂起来晾"],
    moved: "放好了",
    next: "下一张",
    sooner: "少 10 秒",
    longer: "多 10 秒",
  },
}
const SECONDS = [90, 30, 300, 600]
/** Red light only: it is the one color that doesn't fog the paper. */
const LIGHT = {
  "--background": "#1a0403",
  "--foreground": "#ff6a55",
  "--muted-foreground": "#e2503d",
  "--primary": "#ff4a33",
  "--primary-foreground": "#1a0403",
  "--muted": "#43100b",
  "--border": "#4a130d",
  "--input": "#6b1d14",
  "--accent": "#ff4a331f",
  "--accent-pressed": "#ff4a3333",
  "--control-on": "#ff4a33",
  "--ring": "#ff8d7d",
} as React.CSSProperties
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

export default function DarkroomApp() {
  const t = TEXT[useKitLocale()]
  const [tray, setTray] = React.useState(0)
  const [lengths, setLengths] = React.useState(SECONDS)
  // The sheet that is on this page has lain in the developer for a while.
  const [gone, setGone] = React.useState(74)
  const place = React.useRef<HTMLDivElement>(null)
  const seen = useInSight(place)
  const left = Math.max(0, lengths[tray] - gone)
  const calls = left === 0
  React.useEffect(() => {
    if (calls || !seen) return
    const timer = setInterval(() => setGone((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [calls, seen])
  const go = () => {
    setTray((tray + 1) % 4)
    setGone(0)
  }
  // Under the developer the picture comes slowly; in the other trays it is there.
  const shown = tray ? 1 : Math.min(1, gone / lengths[0]) ** 1.6

  return (
    // ui-allow hand-box, page-background: a phone in the dark, whose ground is part of the picture
    <div ref={place} className="dark relative flex h-full flex-col overflow-hidden rounded-2xl bg-background text-foreground" style={LIGHT}>
      <AppTitleRow title={t.name} status={t.print} />
      <div className="flex flex-1 flex-col p-5">
        {/* ui-allow hand-box: the tray, seen from above, with the sheet in it */}
        <div className="grid h-80 place-items-center rounded-xl bg-[#4a0f0a]">
          <Print shown={shown} className="h-68 -rotate-3" />
        </div>
        <p className="mt-6 text-lg">{t.trays[tray]}</p>
        <p className="text-8xl leading-none font-medium tracking-tighter tabular-nums">{clock(left)}</p>
        <ol className="mt-auto grid grid-cols-4 gap-2">
          {t.trays.map((name, i) => (
            <li key={name} className={i === tray ? "text-sm" : "text-sm text-muted-foreground"}>
              <Progress aria-label={name} value={i < tray ? 100 : i === tray ? (100 * (lengths[i] - left)) / lengths[i] : 0} />
              <p className="mt-2">{name}</p>
              <p className="tabular-nums">{clock(lengths[i])}</p>
            </li>
          ))}
        </ol>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="outline" size="lg" disabled={lengths[tray] < 20} onClick={() => setLengths(lengths.map((s, i) => (i === tray ? s - 10 : s)))}>
            {t.sooner}
          </Button>
          <Button variant="outline" size="lg" onClick={() => setLengths(lengths.map((s, i) => (i === tray ? s + 10 : s)))}>
            {t.longer}
          </Button>
        </div>
      </div>
      {calls ? (
        <div role="alert" className="absolute inset-0 z-raised flex flex-col bg-[#ff3a22] p-6 text-[#1a0403] transition-opacity duration-(--duration-spring-effects-fast) starting:opacity-0">
          <p className="text-lg">{t.trays[tray]} {clock(lengths[tray])}</p>
          <p className="mt-2 text-6xl leading-tight font-medium text-balance">{t.move[tray + 1]}</p>
          <Print shown={1} className="m-auto h-64 rotate-4" />
          <Button size="lg" className="w-full [--primary-foreground:#ff6a55] [--primary:#1a0403]" onClick={go}>
            {tray === 3 ? t.next : t.moved}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** The sheet, in the only light there is: a boat before the moon. */
function Print({ shown, className }: { shown: number; className?: string }) {
  return (
    <svg viewBox="0 0 200 250" className={className} aria-hidden>
      <rect width={200} height={250} rx={2} fill="#ff7a66" />
      {/* ui-allow fixed-duration: the picture comes with the clock, a second at a time */}
      <g style={{ opacity: shown }} className="transition-opacity duration-1000 ease-linear motion-reduce:transition-none">
        <rect x={12} y={12} width={176} height={226} fill="#8f1a10" />
        <circle cx={128} cy={78} r={34} fill="#ff7a66" />
        <path d="M12 126C40 112 62 124 88 116S146 106 188 120V150H12Z" fill="#5a0d07" />
        <rect x={12} y={146} width={176} height={92} fill="#a92316" />
        <path d="M94 154H162M84 166H172M98 178H158M106 190H150M112 202H144" stroke="#ff7a66" strokeWidth={4} strokeLinecap="round" />
        <path d="M70 60V164L30 164Q42 104 70 60Z" fill="#ff9a8a" />
        <path d="M76 74V164H112Q108 112 76 74Z" fill="#ffb4a8" />
        <path d="M20 170H124Q114 194 96 194H46Q28 192 20 170Z" fill="#1a0403" />
        <path d="M73 48V172" stroke="#1a0403" strokeWidth={4} />
        <path d="M12 214Q34 206 56 214T100 214T144 214T188 214V238H12Z" fill="#5a0d07" />
      </g>
    </svg>
  )
}
