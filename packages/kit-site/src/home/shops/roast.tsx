// A coffee roaster's batch as it runs: the side has the color of the beans, the chart follows the last good batch, the slider is the gas.
import * as React from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import { AppTitleRow, Button, ChartContainer, Slider, useKitLocale, type ChartConfig, type KitLocale } from "@prismshadow/penguin-kit"

import { useInSight } from "../shop"

const en = {
  name: "Roast",
  bean: "Yirgacheffe, 6 kg",
  fast: "A second here is 15 in the drum",
  phases: ["Drying", "Browning", "First crack", "Roasted too far"],
  rise: (n: string) => `${n}° a minute`,
  time: "In the drum",
  after: "Since the crack",
  gas: "Gas",
  drop: "Drop the beans",
  again: "Next batch",
  now: "This batch",
  last: "Last good batch",
  crack: "First crack",
  result: ["Dropped too early", "Light roast", "Medium roast", "Dark roast"],
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "烘豆",
    bean: "耶加雪菲，6 kg",
    fast: "这里 1 秒，锅里 15 秒",
    phases: ["脱水", "上色", "一爆", "过头了"],
    rise: (n) => `每分钟 ${n}°`,
    time: "入锅",
    after: "一爆后",
    gas: "火力",
    drop: "下豆",
    again: "再烘一锅",
    now: "这一锅",
    last: "上次烘得好的",
    crack: "一爆",
    result: ["下早了", "浅烘", "中烘", "深烘"],
  },
}

const STEP = 6
const CRACK = 196
const TOO_FAR = 218
const END = 720
/** The gas a good batch had, less and less of it. */
const plan = (t: number) => (t < 150 ? 82 : t < 330 ? 72 : t < 480 ? 62 : 50)
/** What the drum does to the beans in one step. */
const warm = (temp: number, gas: number) => temp + (128 + gas * 1.95 - temp) * 0.00192 * STEP
const GOOD = (() => {
  const temps = [92]
  while (temps.length * STEP <= 636) temps.push(warm(temps.at(-1)!, plan((temps.length - 1) * STEP)))
  return temps
})()

/** Green, straw, cinnamon, chestnut, coffee: the color of the beans at a temperature. */
const TONES: [at: number, r: number, g: number, b: number][] = [
  [90, 158, 178, 98],
  [130, 200, 184, 92],
  [158, 218, 164, 76],
  [180, 184, 112, 52],
  [198, 134, 74, 36],
  [210, 92, 48, 26],
  [225, 44, 26, 20],
]
function toneAt(temp: number, shade = 1) {
  const i = Math.max(1, TONES.findIndex(([at]) => at >= temp))
  const [a, b] = temp >= 225 ? [TONES[6], TONES[6]] : [TONES[i - 1], TONES[i]]
  const p = b[0] === a[0] ? 0 : Math.max(0, (temp - a[0]) / (b[0] - a[0]))
  return `rgb(${[1, 2, 3].map((c) => Math.round((a[c] + (b[c] - a[c]) * p) * shade)).join(" ")})`
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
/** The batch as the visitor finds it, a few minutes in. */
const FOUND = GOOD.slice(0, 48).map((temp, i) => temp + Math.sin(i / 7) * 1.4)

export default function RoastApp() {
  const t = TEXT[useKitLocale()]
  const [temps, setTemps] = React.useState(FOUND)
  const [gas, setGas] = React.useState<number>()
  const [dropped, setDropped] = React.useState(false)
  const place = React.useRef<HTMLDivElement>(null)
  const seen = useInSight(place)
  const at = (temps.length - 1) * STEP
  const temp = temps.at(-1)!
  // Until somebody takes the slider, the gas goes by the plan.
  const flame = gas ?? plan(at)
  const over = dropped || at >= END
  React.useEffect(() => {
    if (!seen || over) return
    const timer = setInterval(() => setTemps((was) => [...was, warm(was.at(-1)!, flame)]), 400)
    return () => clearInterval(timer)
  }, [seen, over, flame])
  // Left alone, it drops the beans where the good batch did.
  React.useEffect(() => {
    if (gas === undefined && temps.length >= GOOD.length) setDropped(true)
  }, [gas, temps])

  const cracked = temps.findIndex((n) => n >= CRACK)
  const after = cracked < 0 ? 0 : at - cracked * STEP
  const rise = ((temp - (temps.at(-6) ?? temp)) * 60) / (5 * STEP)
  const dark = temp > 172
  const data = React.useMemo(() => Array.from({ length: END / STEP + 1 }, (_, i) => ({ at: i * STEP, now: temps[i], last: GOOD[i] })), [temps])
  const config = { now: { label: t.now, color: "var(--foreground)" }, last: { label: t.last, color: "var(--muted-foreground)" } } satisfies ChartConfig

  return (
    <div ref={place} className="@container/app flex h-full flex-col">
      <AppTitleRow title={t.name} status={t.bean} />
      <div className="grid min-h-0 flex-1 @2xl/app:grid-cols-[19rem_minmax(0,1fr)]">
        {/* ui-allow fixed-duration: from one reading to the next */}
        <div className="relative flex min-h-80 flex-col overflow-hidden p-5 transition-[background-color] duration-400 ease-linear @2xl/app:p-6" style={{ background: toneAt(temp), color: dark ? "#fff4e6" : "#2a1c08" }}>
          <p className="text-lg">{over ? t.result[cracked < 0 ? 0 : temp < 204 ? 1 : temp < 212 ? 2 : 3] : t.phases[temp < 150 ? 0 : temp < CRACK ? 1 : temp < TOO_FAR ? 2 : 3]}</p>
          <p className="text-8xl leading-none font-medium tracking-tighter tabular-nums">{Math.round(temp)}°</p>
          <p className="mt-2 tabular-nums">{t.rise(`${rise < 0 ? "−" : "+"}${Math.abs(rise).toFixed(1)}`)}</p>
          <Beans temp={temp} className="absolute -end-14 -bottom-16 w-88" />
        </div>
        <div className="flex min-w-0 flex-col gap-5 p-4 @2xl/app:p-6">
          <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
            <Figure name={t.time} value={clock(at)} />
            <Figure name={t.after} value={after ? clock(after) : "—"} />
            <p className="ms-auto text-sm text-muted-foreground">{t.fast}</p>
          </div>
          <ChartContainer config={config} className="aspect-auto min-h-64 w-full flex-1">
            <LineChart data={data} margin={{ left: 0, right: 12, top: 12 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="at" type="number" domain={[0, END]} ticks={[0, 120, 240, 360, 480, 600, 720]} tickFormatter={(s: number) => clock(s)} tickLine={false} axisLine={false} tickMargin={8} />
              <YAxis domain={[80, 230]} ticks={[90, 130, 170, 210]} tickFormatter={(n: number) => `${n}°`} tickLine={false} axisLine={false} width={44} />
              <ReferenceLine y={CRACK} stroke="var(--border)" label={{ value: `${t.crack} ${CRACK}°`, position: "insideTopLeft", fill: "var(--muted-foreground)", fontSize: 13 }} />
              <Line isAnimationActive={false} dataKey="last" type="monotone" stroke="var(--color-last)" strokeWidth={2} strokeDasharray="3 6" strokeLinecap="round" dot={false} />
              <Line isAnimationActive={false} dataKey="now" type="monotone" stroke={toneAt(temp, 0.92)} strokeWidth={6} strokeLinecap="round" dot={false} />
            </LineChart>
          </ChartContainer>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 border-t pt-5">
            <div className="flex min-w-56 flex-1 items-center gap-4">
              <span className="w-20 shrink-0 tabular-nums">
                {t.gas} {flame}%
              </span>
              <Slider aria-label={t.gas} disabled={over} value={[flame]} onValueChange={(to) => setGas(Array.isArray(to) ? to[0] : (to as number))} />
            </div>
            <Button
              size="lg"
              className="min-w-32"
              onClick={() => {
                if (over) {
                  setTemps([92])
                  setGas(undefined)
                }
                setDropped(!over)
              }}
            >
              {over ? t.again : t.drop}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Figure({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{name}</p>
      <p className="text-3xl font-medium tabular-nums">{value}</p>
    </div>
  )
}

const PILE: [x: number, y: number, turn: number, size: number][] = [
  [96, 236, -24, 1],
  [214, 262, 38, 1.05],
  [160, 160, 12, 1.1],
  [282, 178, -48, 1],
  [238, 88, 66, 0.92],
  [54, 316, 58, 0.95],
  [318, 292, 8, 1.1],
]

/** A few beans of the batch, a shade from the side they lie on. */
function Beans({ temp, className }: { temp: number; className?: string }) {
  const swell = temp > CRACK ? 1.12 : 1
  return (
    <svg viewBox="0 0 360 360" className={className} aria-hidden>
      {PILE.map(([x, y, turned, size], i) => (
        <g key={i} transform={`translate(${x} ${y}) rotate(${turned}) scale(${size * swell})`}>
          <ellipse cx={5} cy={9} rx={44} ry={62} fill="#1c0f05" opacity={0.22} />
          <ellipse rx={44} ry={62} fill={toneAt(temp, i % 2 ? 0.8 : 0.72)} />
          <ellipse cx={-9} cy={-12} rx={26} ry={42} fill={toneAt(temp, i % 2 ? 0.9 : 0.83)} />
          <path d="M4 -58C-20 -24 24 14 -2 58" fill="none" stroke={toneAt(temp, 0.46)} strokeWidth={7} strokeLinecap="round" />
        </g>
      ))}
    </svg>
  )
}
