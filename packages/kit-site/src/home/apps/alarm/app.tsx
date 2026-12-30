// A page for one Agent and one task: the checkout fails at night. It looks for the cause step by step, and asks before it touches the live site.
import * as React from "react"
import { CircleDashedIcon } from "lucide-react"
import { Line, LineChart, ReferenceLine, useXAxisScale, useYAxisScale, XAxis, YAxis } from "recharts"
import {
  AnimatedNumber, AppTitleRow, Bubble, BubbleContent, ChartContainer, cn,
  Confirmation, ConfirmationAccepted, ConfirmationAction, ConfirmationActions, ConfirmationDescription, ConfirmationRejected, ConfirmationRequest, ConfirmationTitle,
  Diff, DiffContent, DiffHeader, DiffStat, DiffTitle, LogView, LogViewContent, MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport,
  Progress, PromptInput, PromptInputFooter, PromptInputSubmit, PromptInputTextarea, PromptInputTools, Status, Suggestion, Suggestions,
  Timeline, TimelineContent, TimelineHeader, TimelineIndicator, TimelineItem, TimelineTime, TimelineTitle, Tool, ToolContent, ToolHeader, ToolTarget, ToolTitle, Trace, TraceIcon, TraceLine, TraceTitle, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit"

const en = {
  name: "Checkout alarm",
  again: "Start over",
  rate: ["of checkouts fail", "Back to normal"],
  ask: "The alarm went off at 3:12, checkouts are failing. What is going on? Ask me before you touch the live site.",
  steps: ["Read logs", "Check deploys", "Compare code", "Try an old cart"],
  found: ["412 identical errors", "v482, 8 minutes earlier", "one line in cart.ts", "v482 fails, v481 works"],
  deploys: ["v482, prices in several currencies", "v481, larger buttons on the phone", "v480, new footer"],
  cause: ["v482 can’t read the prices in older carts.", "What was put in a cart before 03:04 has a plain number as its price. The new code looks for price.amount, gets NaN, and the bank refuses the payment."],
  roll: ["Roll back to v481?", "Prices in several currencies go offline with it.", "Not now", "Roll back", "You said yes at 03:17.", "Nothing changed. The site still runs v482."],
  well: ["Checkouts work again.", "The older carts are intact, and customers can pay with them."],
  wish: { yes: "Roll back after all", record: "Write the report", fix: "Repair v482", go: "Go on", on: "Go on rolling back" },
  fixed: "Now it reads both kinds of price. I haven’t deployed it.",
  report: (min: number) => `Checkouts failed for ${min} minutes`,
  events: ["v482 is live", "The alarm goes off", "Cause found", "You allow the rollback", "Checkouts work again"],
  note: ["Add a note for the report", "It will be in the report."],
  stopped: "Stopped",
}
type Text = typeof en
const TEXT: Record<KitLocale, Text> = {
  en,
  zh: {
    name: "结账报警",
    again: "从头来",
    rate: ["的结账失败", "恢复正常"],
    ask: "3:12 报警，结账大片失败，查查怎么回事。动线上之前先问我。",
    steps: ["查日志", "看发布", "比代码", "试旧购物车"],
    found: ["同一个错误，412 次", "v482，报警前 8 分钟上线", "cart.ts 改了一行", "v482 失败，v481 正常"],
    deploys: ["v482，价格支持多种货币", "v481，手机上按钮加大", "v480，新页脚"],
    cause: ["v482 读不懂旧购物车里的价格。", "03:04 之前放进购物车的商品，价格只是一个数字。新代码去读 price.amount，得到 NaN，银行就拒了这笔扣款。"],
    roll: ["回滚到 v481 吗？", "多种货币的价格会一起下线。", "先不动", "回滚", "你在 03:17 同意了。", "没有动，线上还是 v482。"],
    well: ["结账恢复了。", "旧购物车都还在，顾客可以接着付款。"],
    wish: { yes: "还是回滚吧", record: "写事故记录", fix: "把 v482 修好", go: "接着查", on: "继续回滚" },
    fixed: "两种价格都能读了，还没有上线。",
    report: (min) => `结账失败了 ${min} 分钟`,
    events: ["v482 上线", "报警", "找到原因", "你同意回滚", "结账恢复"],
    note: ["补一句，写进事故记录", "记下了，会写进事故记录。"],
    stopped: "停下了",
  },
}

// Minutes after 3:00: the deploy, the alarm, the cause, the yes, the end of it, the edge of the chart.
const [LIVE, ALARM, FOUND, YES, WELL, END] = [4, 12, 16, 17, 19, 22]
// The work goes in beats: six for each step, four for the answer, then it waits for a yes.
const [ANSWER, WAIT, DONE, LAST] = [24, 28, 36, 46]
const [FROM, TO] = [[0, 6, 12, 18, WAIT], [6, 12, 18, ANSWER, DONE]]
const timeAt = (beat: number) => (beat <= WAIT ? ALARM + beat / 7 : beat <= DONE ? YES + ((beat - WAIT - 1) * 2) / 7 : WELL + (beat - DONE) * 0.3)
const clock = (t: number) => `03:${String(Math.floor(t)).padStart(2, "0")}`
/** How many checkouts of a hundred fail; from `back` on, the old version returns to one server after the other. */
const failing = (t: number, back: number) => {
  const sway = Math.sin(t * 5.3) + Math.sin(t * 2.1)
  return 0.3 + sway * 0.05 + Math.max(0, 38 * (1 - Math.exp((LIVE - t) / 1.4)) + (t > LIVE ? sway : 0)) * Math.min(1, Math.max(0, 1 - ((t - back) * 7) / 12))
}

const ERROR = "\u001b[31mERROR\u001b[39m POST /checkout 502 charge refused: amount is NaN"
const LOGS = [`03:12:07 ${ERROR}`, "03:12:08 INFO  POST /checkout 200 charged 128.00", `03:12:09 ${ERROR}`, "03:12:09 INFO  GET /cart 200", `03:12:11 ${ERROR}`, "03:12:12 INFO  POST /checkout 200 charged 45.50", `03:12:14 ${ERROR}`]
const DEPLOYED = ["03:04", "22:40", "18:15"]
const TRIED = ["v481 total 86.00 \u001b[32mcharged\u001b[39m", "v482 total NaN   \u001b[31mrefused\u001b[39m"]
const [V481, V482, V483] = ["item.price", "item.price.amount", "(item.price.amount ?? item.price)"].map((price) => `export function total(cart: Cart) {\n  return cart.items.reduce((sum, item) => sum + ${price}, 0)\n}`)
const COMMAND = "deploy rollback checkout-api --to v481"
const TARGETS = ["checkout-api", "v480 … v482", "v481 … v482", "cart from 03:01", COMMAND]
const AXIS = [{ at: -4, none: 0 }, { at: END, none: 0 }]
const Now = React.createContext(0)
const LARGE = "text-2xl font-medium tracking-tight text-pretty [@media(height>=48rem)]:@3xl/app:text-3xl"
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

export default function AlarmApp({ playing = true, headingLevel }: { playing?: boolean; headingLevel?: 1 | 2 | 3 }) {
  const t = TEXT[useKitLocale()]
  const [beat, setBeat] = React.useState(() => (still() ? WAIT : 0))
  const [allowed, setAllowed] = React.useState<boolean>()
  const [stopped, setStopped] = React.useState(false)
  const [more, setMore] = React.useState<{ is: "note" | "record" | "fix"; beat: number; text: string }[]>([])
  const [writing, setWriting] = React.useState(false)
  const [opened, setOpened] = React.useState<Record<number, boolean>>({})
  // Whoever pressed a key goes on in the box, since the button they were on goes.
  const box = React.useRef<HTMLTextAreaElement>(null)
  const until = allowed ? LAST : WAIT
  const works = !stopped && beat < Math.min(until, DONE)
  React.useEffect(() => {
    if (!playing || stopped || beat >= until) return
    const timer = setTimeout(() => React.startTransition(() => setBeat(still() ? until : beat + 1)), 480)
    return () => clearTimeout(timer)
  }, [playing, stopped, beat, until])

  const now = timeAt(beat)
  const back = beat > WAIT ? YES : END
  const well = beat >= DONE
  const [yes, no] = React.useMemo(() => [() => (setAllowed(true), setBeat(WAIT + 1)), () => setAllowed(false)], [])
  const add = (is: "note" | "record" | "fix", text = t.wish[is as "fix"]) => setMore([...more, { is, beat, text }])
  const wishes = { go: () => setStopped(false), on: () => setStopped(false), yes, record: () => add("record"), fix: () => add("fix") }
  const offered = (stopped ? [beat > WAIT ? "on" : "go"] : well ? ["record", "fix"] : allowed === false ? ["yes", "fix"] : []).filter((wish) => !more.some((m) => m.is === wish)) as (keyof typeof wishes)[]
  const restart = React.useCallback(() => (setBeat(0), setAllowed(undefined), setStopped(false), setMore([]), setOpened({})), [])
  const open = React.useCallback((i: number, to: boolean) => setOpened((was) => ({ ...was, [i]: to })), [])

  const report = [LIVE, ALARM, FOUND, YES, WELL].map((at, i) => ({ at, text: t.events[i] })).concat(more.filter((m) => m.is === "note").map((m) => ({ at: timeAt(m.beat), text: m.text }))).sort((a, b) => a.at - b.at)
  // Each step is told only of its own beats, so that one that is done, or still to come, isn't drawn again.
  const step = (i: number) => <Step key={i} t={t} i={i} beat={Math.min(Math.max(beat, FROM[i] - 1), TO[i])} stopped={stopped && beat < TO[i]} open={opened[i]} onOpen={open} />

  /** What was asked for or added between two beats, so that it stays where it was said. */
  const said = (from: number, to: number) =>
    more.map((m, i) =>
      m.beat < from || m.beat >= to ? null : (
        <Part key={i} id={`more-${i}`}>
          <Mine>{m.text}</Mine>
          {m.is === "record" ? <p className={LARGE}>{t.report(WELL - LIVE)}</p> : null}
          {m.is === "record" ? <Events list={report.map(({ at, text }) => [clock(at), text])} /> : null}
          {m.is === "fix" ? <Change before={V482} after={V483} /> : null}
          {m.is === "record" ? null : <p>{m.is === "fix" ? t.fixed : t.note[1]}</p>}
        </Part>
      ),
    )

  return (
    <div className="@container/app flex h-full flex-col">
      <AppTitleRow title={t.name} status="checkout-api" headingLevel={headingLevel} buttons={[{ id: "again", label: t.again, onPress: restart }]} />
      {/* In a low window the number stands beside the talk, so that the steps are still in sight when it asks. */}
      <div className="flex min-h-0 flex-1 flex-col [@media(height<48rem)]:@xl/app:flex-row">
        <section className={cn("grid shrink-0 grid-cols-1 gap-x-8 px-5 py-4 transition-colors duration-(--duration-spring-effects-slow) ease-(--ease-spring-effects-slow) @3xl/app:h-56 @3xl/app:grid-cols-[15rem_minmax(0,1fr)] [@media(height<48rem)]:@xl/app:h-auto [@media(height<48rem)]:@xl/app:w-60 [@media(height<48rem)]:@xl/app:grid-cols-1", well ? "bg-[#3ecf8e] text-[#00281a]" : "bg-[#ff5436] text-[#260400]")}>
          <div className="flex flex-col justify-between">
            <p className="text-lg tabular-nums">{clock(now)}</p>
            <p className="text-lg">
              <span className="block text-7xl leading-none font-medium tracking-tighter tabular-nums @3xl/app:text-8xl"><AnimatedNumber value={failing(now, back)} formatter={(n) => `${n < 2 ? n.toFixed(1) : Math.round(n)}%`} /></span>
              {t.rate[+well]}
            </p>
          </div>
          <Now value={now}><Rate back={back} t={t} /></Now>
        </section>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <MessageScrollerProvider autoScroll>
            <MessageScroller className="min-h-0 flex-1">
              <MessageScrollerViewport aria-label={t.name} className="overscroll-auto">
                <MessageScrollerContent aria-busy={works} className="gap-5 p-5 [@media(height<48rem)]:gap-4">
                  <Part id="ask"><Mine>{t.ask}</Mine></Part>
                  <Part id="steps"><Trace>{t.steps.map((_, i) => step(i))}</Trace></Part>
                  {said(0, ANSWER)}
                  {beat >= ANSWER ? <Answer id="answer" text={t.cause} shown={(beat - ANSWER + 1) / 4} /> : null}
                  {said(ANSWER, WAIT)}
                  {beat >= WAIT ? (
                    <Part id="roll">
                      <Roll t={t} allowed={allowed} onYes={yes} onNo={no} />
                    </Part>
                  ) : null}
                  {said(WAIT, WAIT + 1)}
                  {beat > WAIT ? <Part id="rolling"><Trace>{step(4)}</Trace></Part> : null}
                  {said(WAIT + 1, DONE)}
                  {well ? <Answer id="well" text={t.well} /> : null}
                  {said(DONE, LAST + 1)}
                  {offered.length ? (
                    <Part id="next">
                      {stopped ? <Status status="stopped">{t.stopped}</Status> : null}
                      <Suggestions>
                        {offered.map((wish) => (<Suggestion key={wish} suggestion={t.wish[wish]} onClick={() => (document.activeElement?.matches(":focus-visible") && box.current!.focus(), wishes[wish]())} />))}
                      </Suggestions>
                    </Part>
                  ) : null}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
          <PromptInput variant="raised" inline className="mx-5 mb-4 w-auto" onSubmit={({ text }) => (setWriting(false), text.trim() && add("note", text.trim()), undefined)}>
            <PromptInputTextarea ref={box} maxLength={120} placeholder={t.note[0]} onChange={(event) => setWriting(event.target.value.trim() !== "")} />
            <PromptInputFooter><PromptInputTools /><PromptInputSubmit status={works && !writing ? "streaming" : "ready"} onStop={() => setStopped(true)} /></PromptInputFooter>
          </PromptInput>
        </div>
      </div>
    </div>
  )
}

/** One step: to come, at work with what it finds so far, or done and named by what it found. */
const Step = React.memo(function Step({ t, i, beat, stopped, open, onOpen }: { t: Text; i: number; beat: number; stopped: boolean; open?: boolean; onOpen: (i: number, open: boolean) => void }) {
  const name = t.steps[i] ?? t.roll[3]
  const done = beat >= TO[i]
  const found = i === 4 ? `${Math.min(12, (beat - WAIT - 1) * 2)} / 12` : done ? t.found[i] : undefined
  if (beat < FROM[i]) return <TraceLine status="pending"><TraceIcon children={<CircleDashedIcon />} /><TraceTitle>{name}</TraceTitle></TraceLine>
  return (
    <Tool state={done ? "output-available" : stopped ? "output-cancelled" : "input-available"} open={open ?? !done} onOpenChange={(to) => onOpen(i, to)}>
      <ToolHeader>
        <ToolTitle>{name}</ToolTitle>
        <ToolTarget code={!found} className={cn(found && "text-foreground")}>{found ?? TARGETS[i]}</ToolTarget>
      </ToolHeader>
      <ToolContent>
        {i === 0 ? <Log lines={LOGS.slice(0, 2 + beat)} /> : null}
        {i === 1 ? <Events list={t.deploys.map((what, n) => [DEPLOYED[n], what])} /> : null}
        {i === 2 ? <Change before={V481} after={V482} /> : null}
        {i === 3 ? <Log lines={TRIED.slice(0, Math.ceil((beat - 17) / 3))} /> : null}
        {i === 4 ? <Progress aria-label={name} value={((beat - WAIT - 1) / 6) * 100} /> : null}
      </ToolContent>
    </Tool>
  )
})

/** Nothing goes live before somebody says yes. */
const Roll = React.memo(function Roll({ t, allowed, onYes, onNo }: { t: Text; allowed?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Confirmation state={allowed === undefined ? "approval-requested" : "output-available"} approval={{ approved: allowed }}>
      <ConfirmationTitle>{t.roll[0]}</ConfirmationTitle>
      <ConfirmationDescription>{t.roll[1]}</ConfirmationDescription>
      <ConfirmationRequest><Log lines={[COMMAND]} /></ConfirmationRequest>
      <ConfirmationAccepted>{t.roll[4]}</ConfirmationAccepted>
      <ConfirmationRejected>{t.roll[5]}</ConfirmationRejected>
      <ConfirmationActions>
        <ConfirmationAction decision="deny" onClick={onNo}>{t.roll[2]}</ConfirmationAction>
        <ConfirmationAction decision="allow" onClick={onYes}>{t.roll[3]}</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
})

/** The share of failed checkouts. The chart is drawn once; the line alone goes on with the night. */
const Rate = React.memo(function Rate({ back, t }: { back: number; t: Text }) {
  return (
    <ChartContainer config={{}} className="aspect-auto h-24 w-full text-current @3xl/app:h-full [@media(height<48rem)]:@xl/app:h-32 [@media(height<48rem)]:@xl/app:self-end">
      <LineChart accessibilityLayer={false} data={AXIS} margin={{ left: 4, right: 4, top: 4, bottom: 4 }}>
        <XAxis hide dataKey="at" type="number" domain={[-4, END]} />
        <YAxis hide domain={[0, 50]} />
        {[LIVE, back].map((at, i) => (at < END ? <ReferenceLine key={at} x={at} stroke="currentColor" strokeDasharray="2 5" label={{ value: i ? t.roll[3] : t.events[0], position: i ? "insideBottomRight" : "insideTopLeft", fill: "currentColor", fontSize: "0.875rem" }} /> : null))}
        <Line dataKey="none" stroke="none" dot={false} activeDot={false} isAnimationActive={false} />
        <Failed back={back} />
      </LineChart>
    </ChartContainer>
  )
})

function Failed({ back }: { back: number }) {
  const [x, y, now] = [useXAxisScale(), useYAxisScale(), React.use(Now)]
  if (!x || !y) return null
  const line = Array.from({ length: Math.floor((now + 4) * 7) + 1 }, (_, i) => i / 7 - 4).map((at) => `${x(at)!.toFixed(1)},${y(failing(at, back))!.toFixed(1)}`)
  return <polyline points={line.join(" ")} fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
}

const Part = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <MessageScrollerItem messageId={id} className="flex flex-col gap-3">{children}</MessageScrollerItem>
)

const Answer = ({ id, text: [short, why], shown = 1 }: { id: string; text: string[]; shown?: number }) => (
  <Part id={id}>
    <p className={LARGE}>{short}</p>
    <p className="max-w-2xl">{why.slice(0, Math.ceil(why.length * shown))}</p>
  </Part>
)

const Mine = React.memo(({ children }: { children: string }) => (
  <Bubble variant="muted" align="end"><BubbleContent>{children}</BubbleContent></Bubble>
))

const Log = ({ lines }: { lines: string[] }) => (
  <LogView><LogViewContent lines={lines} wrap aria-label="Log" /></LogView>
)

const Change = ({ before, after }: { before: string; after: string }) => (
  <Diff before={before} after={after}>
    <DiffHeader><DiffTitle>src/cart.ts</DiffTitle><DiffStat /></DiffHeader>
    <DiffContent wrap />
  </Diff>
)

const Events = ({ list }: { list: string[][] }) => (
  <Timeline>
    {list.map(([time, what]) => (
      <TimelineItem key={time + what}>
        <TimelineIndicator />
        <TimelineContent>
          <TimelineHeader><TimelineTitle>{what}</TimelineTitle><TimelineTime>{time}</TimelineTime></TimelineHeader>
        </TimelineContent>
      </TimelineItem>
    ))}
  </Timeline>
)
