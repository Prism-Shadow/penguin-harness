// A coffee roaster's batch as it runs: the side has the color of the beans, the chart follows the last good batch, the slider is the gas.
import * as React from "react"
import { FlameKindlingIcon } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceLine, usePlotArea, useXAxisScale, useYAxisScale, XAxis, YAxis, ZIndexLayer } from "recharts"
import { Alert, AlertAction, AlertDescription, AlertTitle, AppTitleRow, Button, ChartContainer, Slider, cn, useKitLocale, type ChartConfig, type KitLocale } from "@prismshadow/penguin-kit"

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
  crack: "First crack",
  outNow: "The flame is out",
  outThen: "The beans are cooling. Light it now and this batch can still be saved.",
  light: "Light it again",
  lost: "The beans have gone cold. This batch can’t be saved.",
  cold: "Gone cold",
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
    crack: "一爆",
    outNow: "火灭了",
    outThen: "豆子正在凉下来。现在点火，这一锅还有救。",
    light: "重新点火",
    lost: "豆子已经凉透，这一锅救不回来了。",
    cold: "凉了",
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
/** The batch as it is found, a few minutes in. */
const FOUND = GOOD.slice(0, 48).map((temp, i) => temp + Math.sin(i / 7) * 1.4)
/** The same batch half a minute after its flame went out. */
const COOLING = [...FOUND]
for (let i = 0; i < 5; i++) COOLING.push(warm(COOLING.at(-1)!, 0))
/** Under this, a batch without a flame is lost. */
const COLD = 150

/** A low window, a phone on its side for one, gives its room to what is read and pressed. */
const LOW = {
  title: "[@media(height<18rem)]:@2xl/app:hidden",
  beside: "[@media(height<36rem)]:@max-2xl/app:grid-rows-[auto_minmax(0,1fr)] [@media(height<30rem)]:@2xl/app:grid-cols-[13rem_minmax(0,1fr)]",
  side: "[@media(height<36rem)]:@max-2xl/app:flex-row [@media(height<36rem)]:@max-2xl/app:flex-wrap [@media(height<36rem)]:@max-2xl/app:items-baseline [@media(height<36rem)]:@max-2xl/app:gap-x-3 [@media(height<36rem)]:@max-2xl/app:py-3 [@media(height<30rem)]:@2xl/app:py-3",
  number: "[@media(height<36rem)]:@max-2xl/app:order-first [@media(height<36rem)]:@max-2xl/app:text-6xl [@media(height<30rem)]:@2xl/app:text-6xl",
  beans: "[@media(height<36rem)]:@max-2xl/app:-end-24 [@media(height<36rem)]:@max-2xl/app:-bottom-10 [@media(height<36rem)]:@max-2xl/app:w-44 [@media(height<30rem)]:@2xl/app:-bottom-10 [@media(height<30rem)]:@2xl/app:w-44",
  figures: "[@media(height<36rem)]:@max-2xl/app:hidden [@media(height<30rem)]:@2xl/app:hidden",
}

/** `playing`: the drum turns by itself; without it, it turns once somebody takes the gas. `trouble`: the burner goes out. */
export default function RoastApp({ playing = true, trouble = false, headingLevel }: { playing?: boolean; trouble?: boolean; headingLevel?: 1 | 2 | 3 }) {
  const t = TEXT[useKitLocale()]
  const [temps, setTemps] = React.useState(FOUND)
  const [gas, setGas] = React.useState<number>()
  const [dropped, setDropped] = React.useState(false)
  const [out, setOut] = React.useState(false)
  const at = (temps.length - 1) * STEP
  const temp = temps.at(-1)!
  // Until somebody takes the slider, the gas goes by the plan.
  const flame = gas ?? plan(at)
  const lost = out && temp < COLD
  const over = dropped || lost || at >= END
  const start = (from: number[]) => {
    setTemps(from)
    setGas(undefined)
    setDropped(false)
    setOut(false)
  }
  React.useEffect(() => {
    if ((!playing && gas === undefined) || over) return
    const timer = setInterval(() => setTemps((was) => [...was, warm(was.at(-1)!, out ? 0 : flame)]), 400)
    return () => clearInterval(timer)
  }, [playing, gas, over, out, flame])
  // Left alone, it drops the beans where the good batch did, and after a rest the next batch is on its way.
  React.useEffect(() => {
    if (gas === undefined && !out && temps.length >= GOOD.length) setDropped(true)
  }, [gas, out, temps])
  React.useEffect(() => {
    if (!playing || !over || lost || gas !== undefined) return
    const timer = setTimeout(() => start(FOUND), 6000)
    return () => clearTimeout(timer)
  }, [playing, over, lost, gas])
  React.useEffect(() => {
    start(trouble ? COOLING : FOUND)
    setOut(trouble)
  }, [trouble])

  const cracked = temps.findIndex((n) => n >= CRACK)
  const after = cracked < 0 ? 0 : at - cracked * STEP
  const back = Math.min(5, temps.length - 1)
  const rise = ((temp - temps.at(-1 - back)!) * 60) / (back * STEP)

  return (
    <div className="@container/app flex h-full flex-col">
      <AppTitleRow className={LOW.title} title={t.name} status={t.bean} headingLevel={headingLevel} />
      <div className={cn("grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(11rem,2fr)_minmax(0,5fr)] @2xl/app:grid-cols-[19rem_minmax(0,1fr)] @2xl/app:grid-rows-[minmax(0,1fr)]", LOW.beside)}>
        <div className={cn("relative flex flex-col overflow-hidden p-4 @2xl/app:p-6", LOW.side)} style={{ background: toneAt(temp), color: temp > 172 ? "#fff4e6" : "#2a1c08" }}>
          <Beans temp={temp} className={cn("absolute -end-14 -bottom-16 w-72 @2xl/app:w-88", LOW.beans)} />
          <p className="relative text-lg whitespace-nowrap">{lost ? t.cold : over ? t.result[cracked < 0 ? 0 : temp < 204 ? 1 : temp < 212 ? 2 : 3] : t.phases[temp < 150 ? 0 : temp < CRACK ? 1 : temp < TOO_FAR ? 2 : 3]}</p>
          <p className={cn("relative text-7xl leading-none font-medium tracking-tighter tabular-nums @2xl/app:text-8xl", LOW.number)}>{Math.round(temp)}°</p>
          <p className="relative mt-2 whitespace-nowrap tabular-nums">{back ? t.rise(`${rise < 0 ? "−" : "+"}${Math.abs(rise).toFixed(1)}`) : "\u00a0"}</p>
        </div>
        <div className="flex min-h-0 min-w-0 flex-col gap-3 p-4 @2xl/app:gap-5 @2xl/app:p-6">
          <div className={cn("flex flex-wrap items-end gap-x-10 gap-y-3", LOW.figures)}>
            <Figure name={t.time} value={clock(at)} />
            <Figure name={t.after} value={after ? clock(after) : "—"} />
            <p className="ms-auto text-sm text-muted-foreground @max-2xl/app:hidden">{t.fast}</p>
          </div>
          <Batch value={temps}>
            <Chart />
          </Batch>
          {/* One place for both, as high as the higher one: nothing moves when the flame goes out. */}
          <div className="grid border-t pt-3 @2xl/app:pt-5">
            <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 @2xl/app:gap-x-6 [grid-area:1/1]", out && "invisible")}>
              <div className="flex min-w-44 flex-1 items-center gap-4">
                <span className="w-20 shrink-0 tabular-nums">
                  {t.gas} {flame}%
                </span>
                <Slider aria-label={t.gas} disabled={over} value={[flame]} onValueChange={(to) => setGas(Array.isArray(to) ? to[0] : (to as number))} />
              </div>
              <Button size="lg" className="min-w-28" onClick={() => (over ? start([92]) : setDropped(true))}>
                {over ? t.again : t.drop}
              </Button>
            </div>
            {out ? (
              <Alert variant="destructive" className="self-center [grid-area:1/1]">
                <FlameKindlingIcon />
                <AlertTitle>{t.outNow}</AlertTitle>
                <AlertDescription>{lost ? t.lost : t.outThen}</AlertDescription>
                <AlertAction>
                  <Button size="sm" onClick={() => (lost ? start([92]) : setOut(false))}>
                    {lost ? t.again : t.light}
                  </Button>
                </AlertAction>
              </Alert>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

/** What the drum has shown so far. Only the curve listens, so a new reading makes it longer and draws nothing else. */
const Batch = React.createContext<number[]>([])
const AXIS = Array.from({ length: END / STEP + 1 }, (_, i) => ({ at: i * STEP, last: GOOD[i] }))

const CHART = { last: { color: "var(--muted-foreground)" } } satisfies ChartConfig
/** The one word of the chart, so that another language is no other chart. */
function CrackLabel() {
  const t = TEXT[useKitLocale()]
  const [x, y] = [useXAxisScale(), useYAxisScale()]
  const room = usePlotArea()
  return x && y && room && room.height > 120 ? (
    <text x={x(0)! + 6} y={y(CRACK)! + 18} className="fill-muted-foreground text-sm">
      {t.crack} {CRACK}°
    </text>
  ) : null
}

/** Everything of the chart that stands still. */
const Chart = React.memo(function Chart() {
  return (
    <ChartContainer config={CHART} className="aspect-auto min-h-0 w-full flex-1 [@media(height<18rem)]:@max-2xl/app:invisible">
      <LineChart data={AXIS} margin={{ left: 0, right: 12, top: 12 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="at" type="number" domain={[0, END]} ticks={[0, 120, 240, 360, 480, 600, 720]} tickFormatter={(s: number) => clock(s)} tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis domain={[80, 230]} ticks={[90, 130, 170, 210]} tickFormatter={(n: number) => `${n}°`} tickLine={false} axisLine={false} width={44} />
        <ReferenceLine y={CRACK} stroke="var(--border)" />
        <CrackLabel />
        <Line isAnimationActive={false} dataKey="last" type="monotone" stroke="var(--color-last)" strokeWidth={2} strokeDasharray="3 6" strokeLinecap="round" dot={false} />
        {/* Over the good batch, whose line has 400. */}
        <ZIndexLayer zIndex={500}>
          <Curve />
        </ZIndexLayer>
      </LineChart>
    </ChartContainer>
  )
})

/** The batch itself, as one path in the chart's own scales. In the dark, burnt beans are lighter than they are. */
function Curve() {
  const temps = React.use(Batch)
  const [x, y] = [useXAxisScale(), useYAxisScale()]
  if (!x || !y) return null
  return (
    <path
      data-batch
      d={temps.map((n, i) => `${i ? "L" : "M"}${x(i * STEP)!.toFixed(1)} ${y(n)!.toFixed(1)}`).join("")}
      style={{ "--tone": toneAt(temps.at(-1)!, 0.92) } as React.CSSProperties}
      className="fill-none stroke-(--tone) dark:stroke-[color-mix(in_oklab,var(--tone)_55%,#e0a873)]"
      strokeWidth={6}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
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
