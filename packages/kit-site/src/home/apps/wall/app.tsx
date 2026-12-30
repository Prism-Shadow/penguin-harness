// A route setter's wall: a route is a color, the climber tries it, and the slider says for whom it can be climbed.
import * as React from "react"
import { AppTitleRow, IconText, Segmented, SegmentedItem, Slider, StatusIcon, useKitLocale, type KitLocale } from "@prismshadow/penguin-kit"

import { Boards, ClimberFigure, HoldShape, WALL, loose, pale, plastic, type Climber, type Hold, type Point } from "./art"

const en = {
  name: "Route setting",
  again: "Climb it again",
  reset: "As it was",
  routes: ["Lychee", "Lemon peel", "Mint", "Deep end", "Kiln"],
  height: (cm: number) => `Climber ${cm} cm`,
  goes: (n: number) => `${n} moves, all within reach`,
  short: (move: number, cm: number) => `Move ${move} is ${cm} cm too far`,
  few: "A route needs five holds",
  hold: (n: number) => `Hold ${n}`,
  help: "Press a hold to add it to this route or take it away.",
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "定线",
    again: "再爬一遍",
    reset: "还原",
    routes: ["荔枝", "柠檬皮", "薄荷", "深水区", "窑火"],
    height: (cm) => `身高 ${cm} cm`,
    goes: (n) => `${n} 步，都够得着`,
    short: (move, cm) => `第 ${move} 步差 ${cm} cm`,
    few: "一条线至少要五个点",
    hold: (n) => `岩点 ${n}`,
    help: "点一个岩点，把它加进这条线，或者拿掉。",
  },
}
const GRADES = ["V1", "V2", "V3", "V4", "V5"]

/** The holds of each route from the mat to the top. */
const ROUTES: [x: number, y: number][][] = [
  [[96, 578], [188, 548], [84, 470], [196, 418], [112, 336], [222, 292], [150, 200], [232, 134], [168, 62]],
  [[368, 582], [470, 552], [352, 482], [488, 440], [398, 352], [502, 300], [420, 206], [330, 142], [424, 60]],
  [[660, 578], [764, 560], [636, 484], [770, 446], [676, 362], [792, 318], [706, 214], [806, 150], [724, 58]],
  [[936, 580], [1044, 556], [900, 484], [1056, 440], [958, 344], [1082, 286], [980, 176], [1090, 128], [1010, 50]],
  [[1196, 582], [1306, 552], [1180, 474], [1322, 424], [1216, 330], [1336, 268], [1226, 160], [1322, 96], [1240, 46]],
]
const SHAPES = ["jug", "round", "pinch", "crimp", "pocket"] as const
const SET: Hold[] = ROUTES.flatMap((route, r) =>
  route.map(([x, y], i) => ({ id: r * 20 + i, x, y, route: r, shape: i === route.length - 1 ? "jug" : SHAPES[(i * 2 + r) % 5], size: i === route.length - 1 ? 34 : [30, 22, 27, 24, 20][(i + r * 2) % 5] }))
)
const START = { route: 2, height: 168 }

const routeOf = (holds: Hold[], route: number) => holds.filter((h) => h.route === route).sort((a, b) => b.y - a.y)
/** How far up somebody comes from where their feet are, in the wall's own measure. */
const reachOf = (height: number) => ((height * 1.27) / 100) * WALL.metre
/** The first move that is too far, and by how many centimetres. */
function tooFar(route: Hold[], height: number) {
  for (let k = 0; k + 4 < route.length; k++) {
    const [a, b, to] = [route[k], route[k + 1], route[k + 4]]
    const gap = Math.hypot(to.x - (a.x + b.x) / 2, to.y - (a.y + b.y) / 2) - reachOf(height)
    if (gap > 0) return { move: k + 1, cm: Math.max(1, Math.round((gap / WALL.metre) * 100)) }
  }
  return null
}

export default function WallApp({ playing = true, headingLevel }: { playing?: boolean; headingLevel?: 1 | 2 | 3 }) {
  const t = TEXT[useKitLocale()]
  const [holds, setHolds] = React.useState(SET)
  const [route, setRoute] = React.useState(START.route)
  const [height, setHeight] = React.useState(START.height)
  const [run, setRun] = React.useState(0)
  // The hold the arrow keys are at: the wall is one stop of the Tab key.
  const [at, setAt] = React.useState(START.route * 20)
  const wall = React.useRef<SVGSVGElement>(null)
  const line = React.useMemo(() => routeOf(holds, route), [holds, route])
  const wrong = React.useMemo(() => tooFar(line, height), [line, height])
  const figure = useClimb(line, height, wrong, run, playing)
  const middle = line.length ? line.reduce((sum, h) => sum + h.x, 0) / line.length : 700
  const press = (hold: Hold) => setHolds((was) => was.map((h) => (h.id !== hold.id ? h : { ...h, route: h.route === route ? (SET.find((s) => s.id === h.id)!.route === route ? -1 : SET.find((s) => s.id === h.id)!.route) : route })))

  /** The arrow keys go to the nearest hold on that side, Enter and Space press the one they are at. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    const from = holds.find((h) => h.id === at)!
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      return press(from)
    }
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!way) return
    event.preventDefault()
    const far = (h: Hold) => {
      const [dx, dy] = [h.x - from.x, h.y - from.y]
      const ahead = dx * way[0] + dy * way[1]
      return ahead < 12 ? Infinity : ahead + 2.5 * Math.abs(dx * way[1] + dy * way[0])
    }
    const next = holds.reduce((best, h) => (far(h) < far(best) ? h : best), from)
    if (next !== from) wall.current!.querySelector<SVGGElement>(`[data-hold="${next.id}"]`)!.focus({ preventScroll: true })
  }

  return (
    <div className="@container/app flex flex-col">
      <AppTitleRow
        title={t.name}
        headingLevel={headingLevel}
        buttons={[
          { id: "reset", label: t.reset, disabled: holds === SET, onPress: () => setHolds(SET) },
          { id: "again", label: t.again, icon: "play", primary: true, onPress: () => setRun(run + 1) },
        ]}
      />
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-b px-3 py-3">
        <Segmented value={String(route)} onValueChange={(to) => setRoute(Number(to))} aria-label={t.name}>
          {t.routes.map((name, i) => (
            <SegmentedItem key={name} value={String(i)} aria-label={`${name} ${GRADES[i]}`}>
              {/* ui-allow hand-box: a hold of the route, for its color */}
              <span className="size-3.5 rounded-full" style={{ background: plastic[i][0] }} />
              <span className="@max-2xl/app:hidden">{name}</span>
              <span className="text-muted-foreground tabular-nums @max-lg/app:sr-only">{GRADES[i]}</span>
            </SegmentedItem>
          ))}
        </Segmented>
        <div className="flex min-w-60 grow items-center gap-4 @2xl/app:max-w-md">
          <span className="shrink-0 text-sm tabular-nums">{t.height(height)}</span>
          <Slider aria-label={t.height(height)} min={120} max={195} value={[height]} onValueChange={(to) => setHeight(Array.isArray(to) ? to[0] : (to as number))} />
        </div>
        <p role="status" className="text-sm tabular-nums @4xl/app:ms-auto">
          {line.length < 5 ? (
            <IconText icon={<StatusIcon status="warning" />}>{t.few}</IconText>
          ) : wrong ? (
            <IconText icon={<StatusIcon status="warning" />}>{t.short(wrong.move, wrong.cm)}</IconText>
          ) : (
            <IconText icon={<StatusIcon status="success" />}>{t.goes(line.length - 4)}</IconText>
          )}
        </p>
      </div>
      {/* As wide as the window; on a phone, the part with the route. */}
      <div className="@container/wall h-120 overflow-hidden @4xl/app:aspect-[1400/690] @4xl/app:h-auto">
        <svg
          ref={wall}
          onKeyDown={onKeyDown}
          viewBox={`0 0 ${WALL.width} ${WALL.height}`}
          role="group"
          aria-label={`${t.routes[route]} ${GRADES[route]}`}
          className="[--wall:#dde3eb] dark:[--wall:#39404b] h-full w-(--wide) max-w-none translate-x-(--pan) transition-[translate] duration-(--duration-spring-spatial-slow) ease-(--ease-spring-spatial-slow) @4xl/app:w-full @4xl/app:translate-x-0"
          style={{ "--pan": `clamp(100cqw - var(--wide), 50cqw - ${(middle / 1400).toFixed(3)} * var(--wide), 0px)`, "--wide": "calc(var(--spacing) * 120 * 1400 / 690)" } as React.CSSProperties}
        >
          <Boards />
          {holds.map((h) => {
            const on = h.route === route
            return (
              <g key={h.id} transform={`translate(${h.x} ${h.y})`} data-hold={h.id} role="button" tabIndex={h.id === at ? 0 : -1} aria-pressed={on} aria-label={t.hold(h.id + 1)} onClick={() => press(h)} onFocus={() => setAt(h.id)} className="group/hold cursor-pointer outline-none">
                <circle r={h.size * 1.7} fill="none" strokeWidth={5} className="stroke-ring opacity-0 group-focus-visible/hold:opacity-100" />
                <g className="transition-[scale] duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) hover:scale-112 motion-reduce:transition-none">
                  <HoldShape hold={h} tone={h.route < 0 ? loose : (on ? plastic : pale)[h.route]} />
                </g>
              </g>
            )
          })}
          <ClimberFigure ref={figure} />
        </svg>
      </div>
      <p className="border-t px-3 py-2.5 text-sm text-muted-foreground">{t.help}</p>
    </div>
  )
}

/** Takes the climber up the route, one hand and then one foot, while the wall is in sight; where a move is too far they stay. */
function useClimb(line: Hold[], height: number, wrong: ReturnType<typeof tooFar>, run: number, seen: boolean) {
  const figure = React.useRef<Climber>(null)
  const now = React.useRef<Point[]>(null)
  const [step, setStep] = React.useState(0)
  React.useEffect(() => setStep(0), [line, run])
  const last = Math.max(0, (line.length - 4) * 2)
  // An even step has the feet follow, an odd one a hand go ahead.
  const until = wrong ? (wrong.move - 1) * 2 + 1 : last
  const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches
  const at = still ? until : Math.min(step, until)
  React.useEffect(() => {
    if (!seen || still) return
    // At the top a rest, then once more from the mat.
    const over = at >= until
    const timer = setTimeout(() => setStep(over ? 0 : at + 1), over ? 3200 : 620)
    return () => clearTimeout(timer)
  }, [at, until, seen, still, line, run])

  React.useLayoutEffect(() => {
    if (line.length < 5) return
    const k = Math.floor(at / 2)
    const ahead = at % 2
    const hold = (i: number) => line[Math.min(i, line.length - 1)]
    // Each limb takes every other hold, so the two hands and the two feet pass each other.
    const pair = (from: number) => (from % 2 ? [hold(from + 1), hold(from)] : [hold(from), hold(from + 1)])
    const want: Point[] = [...pair(k + 2 + ahead), ...pair(k)].map((h, i) => ({ x: h.x, y: h.y + (i < 2 ? 2 : -14) }))
    // The hand that doesn't get there ends as far below the hold as is missing.
    if (wrong && at === until) {
      const missed = want.findIndex((w, i) => i < 2 && w.x === hold(k + 4).x)
      if (missed >= 0) want[missed].y += 26 + (wrong.cm / 100) * WALL.metre
    }
    const from = now.current
    const jump = !from || still || at === 0
    const start = performance.now()
    let frame = 0
    const draw = (time: number) => {
      const p = jump ? 1 : Math.min(1, (time - start) / 460)
      const e = 1 - (1 - p) ** 3
      const pose = want.map((w, i) => ({ x: (from?.[i].x ?? w.x) * (1 - e) + w.x * e, y: (from?.[i].y ?? w.y) * (1 - e) + w.y * e }))
      if (jump) pose.forEach((q, i) => Object.assign(q, want[i]))
      now.current = pose
      figure.current?.pose({ hands: [pose[0], pose[1]], feet: [pose[2], pose[3]] }, height)
      if (p < 1) frame = requestAnimationFrame(draw)
    }
    draw(start)
    return () => cancelAnimationFrame(frame)
  }, [at, until, wrong, line, height, still])
  return figure
}
