// Today's menu of a small restaurant: what is off goes from the sheet, and each language has a sheet of its own.
import * as React from "react"
import { AppTitleRow, Card, Field, FieldLabel, Input, Segmented, SegmentedItem, Switch, useKitLocale, type KitLocale } from "@prismshadow/penguin-kit"

const en = {
  name: "Today’s menu",
  sheet: "Language of the sheet",
  on: "In the kitchen today",
  line: "Line under the name",
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: { name: "今日菜单", sheet: "菜单的语言", on: "今天厨房有", line: "店名下面的一句" },
}
type Dish = { id: string; zh: string; en: string; more: string; price: number; said: string }
const DISHES: Dish[] = [
  { id: "bass", zh: "清蒸鲈鱼", en: "Steamed sea bass", more: "ginger, scallion, hot oil", price: 88, said: "八十八" },
  { id: "pork", zh: "冬笋烧肉", en: "Pork with winter bamboo", more: "two hours in soy and rice wine", price: 68, said: "六十八" },
  { id: "ribs", zh: "糖醋小排", en: "Sweet and sour ribs", more: "black vinegar, rock sugar", price: 58, said: "五十八" },
  { id: "tofu", zh: "蟹粉豆腐", en: "Crab roe tofu", more: "this year’s last crabs", price: 76, said: "七十六" },
  { id: "greens", zh: "清炒豆苗", en: "Pea shoots", more: "garlic, a little lard", price: 32, said: "三十二" },
  { id: "noodles", zh: "葱油拌面", en: "Scallion oil noodles", more: "shallots fried dark", price: 18, said: "十八" },
  { id: "wonton", zh: "荠菜馄饨", en: "Shepherd’s purse wontons", more: "eight in clear broth", price: 26, said: "二十六" },
]
const HOUSE = { zh: "河埠头", en: "The Landing" }
const LINES: Record<KitLocale, string> = { zh: "十二月三十日，鱼是早上到的", en: "30 December. The fish came in this morning." }

export default function MenuApp({ headingLevel }: { headingLevel?: 1 | 2 | 3 }) {
  const kit = useKitLocale()
  const t = TEXT[kit]
  const [lang, setLang] = React.useState<KitLocale>()
  const [off, setOff] = React.useState<string[]>(["tofu"])
  const [lines, setLines] = React.useState(LINES)
  const sheet = lang ?? kit
  const dishes = DISHES.filter((d) => !off.includes(d.id))
  return (
    <Card flush className="@container/app h-full gap-0">
      <AppTitleRow title={t.name} headingLevel={headingLevel} />
      <div className="grid min-h-0 flex-1 grid-cols-1 @2xl/app:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="relative grid min-h-136 grid-cols-1 place-items-center overflow-hidden bg-[#2450c4] p-5 @2xl/app:p-8 dark:bg-[#1d43a8]">
          <Plate className="absolute -start-20 -bottom-44 size-120" />
          {/* ui-allow hand-box: the printed sheet, white in the dark too */}
          <article key={sheet} lang={sheet === "zh" ? "zh-CN" : "en"} className={`relative flex rounded-sm bg-[#fdfcf8] p-2 font-serif text-[#17348c] ${sheet === "zh" ? "h-108 w-full max-w-xl self-start" : "h-full w-full max-w-sm @2xl/app:justify-self-end"} transition-[opacity,rotate] duration-(--duration-spring-spatial-slow) ease-(--ease-spring-spatial-slow) motion-reduce:transition-none starting:-rotate-3 starting:opacity-0`}>
            {/* ui-allow hand-box: the double rule of a printed menu */}
            <div className="flex w-full border-2 border-[#2450c4] p-2 @xs/app:p-3 @2xl/app:p-5 outline outline-offset-2 outline-[#2450c4]">
              {sheet === "zh" ? <Upright line={lines.zh} dishes={dishes} /> : <Level line={lines.en} dishes={dishes} />}
            </div>
          </article>
        </div>
        <div className="flex flex-col gap-5 p-4 @2xl/app:p-5">
          <Segmented value={sheet} onValueChange={(to) => setLang(to as KitLocale)} aria-label={t.sheet} className="w-full">
            <SegmentedItem value="zh">中文</SegmentedItem>
            <SegmentedItem value="en">English</SegmentedItem>
          </Segmented>
          <div>
            <p className="text-sm font-medium">{t.on}</p>
            <ul className="mt-1 flex flex-col divide-y">
              {DISHES.map((d) => (
                <li key={d.id}>
                  <label className="flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1">{d[kit]}</span>
                    <span className="text-sm text-muted-foreground tabular-nums">¥{d.price}</span>
                    <Switch checked={!off.includes(d.id)} onCheckedChange={(on) => setOff((was) => (on ? was.filter((id) => id !== d.id) : [...was, d.id]))} />
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <Field className="mt-auto">
            <FieldLabel htmlFor="menu-line">{t.line}</FieldLabel>
            <Input id="menu-line" maxLength={44} value={lines[sheet]} onChange={(event) => setLines({ ...lines, [sheet]: event.target.value })} />
          </Field>
        </div>
      </div>
    </Card>
  )
}

/** The Chinese sheet reads from the top down and from the right to the left, its prices in words. */
function Upright({ line, dishes }: { line: string; dishes: Dish[] }) {
  return (
    <div className="flex size-full flex-row-reverse justify-between">
      <header className="flex shrink-0 gap-2 [writing-mode:vertical-rl]">
        <p className="shrink-0 text-3xl leading-tight tracking-widest whitespace-nowrap @md/app:text-5xl">{HOUSE.zh}</p>
        <p className="text-sm tracking-widest">{line}</p>
      </header>
      {dishes.map((d) => (
        <p key={d.id} className="flex items-center justify-between text-base leading-tight tracking-[0.2em] @xs/app:text-lg @md/app:text-xl [writing-mode:vertical-rl] @3xl/app:text-3xl">
          {d.zh}
          <span className="text-base">{d.said}元</span>
        </p>
      ))}
    </div>
  )
}

/** The English one is a list with a line on what is in each dish. */
function Level({ line, dishes }: { line: string; dishes: Dish[] }) {
  return (
    <div className="flex w-full flex-col justify-between gap-3">
      <header className="text-center">
        <p className="text-4xl tracking-tight">{HOUSE.en}</p>
        <p className="mt-1 text-sm italic">{line}</p>
      </header>
      {dishes.map((d) => (
        <div key={d.id} className="grid grid-cols-[1fr_auto] gap-x-4">
          <p className="text-lg leading-snug">{d.en}</p>
          <p className="text-lg tabular-nums">{d.price}</p>
          <p className="text-sm italic opacity-80">{d.more}</p>
        </div>
      ))}
    </div>
  )
}

/** A china plate from above, with a fish painted on it. */
function Plate({ className }: { className?: string }) {
  const blue = "#2450c4"
  return (
    <svg viewBox="-200 -200 400 400" className={className} aria-hidden>
      <circle cx={6} cy={12} r={192} fill="#0d2466" opacity={0.3} />
      <circle r={190} fill="#fdfcf8" />
      <circle r={180} fill="none" stroke={blue} strokeWidth={5} />
      {Array.from({ length: 28 }, (_, i) => (
        <g key={i} transform={`rotate(${(i * 360) / 28})`} fill={blue}>
          <path d="M0 -172Q14 -158 0 -142Q-14 -158 0 -172Z" />
          <circle cx={19} cy={-156} r={4} />
        </g>
      ))}
      <circle r={136} fill="none" stroke={blue} strokeWidth={3} />
      <circle r={128} fill="#eef2fb" />
      <g transform="rotate(-38)" fill={blue}>
        <path d="M-96 0Q-50 -52 22 -34Q56 -24 76 -4L112 -36Q104 0 112 36L76 6Q50 34 6 38Q-58 42 -96 0Z" />
        <path d="M-30 -40Q0 -72 34 -56L24 -32Z" />
        <circle cx={-66} cy={-6} r={8} fill="#fdfcf8" />
        <circle cx={-66} cy={-6} r={4} />
        <path d="M-44 -28Q-28 0 -44 28M-18 -30Q-4 0 -18 30M8 -28Q22 0 8 28M34 -22Q46 0 34 22" fill="none" stroke="#fdfcf8" strokeWidth={5} strokeLinecap="round" />
      </g>
    </svg>
  )
}
