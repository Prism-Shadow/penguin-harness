// An online shop asks its own numbers a question: three helpers look in three places at once, and every claim has its source.
import * as React from "react"
import { MessagesSquareIcon, ReceiptTextIcon, SquareIcon, WarehouseIcon } from "lucide-react"
import { BarChart, XAxis } from "recharts"
import { AppTitleRow, Bubble, BubbleContent, BubbleGroup, Button, Card, CardContent, ChartBar, ChartContainer, ChartKey, ChartTooltip, ChartTooltipContent, Citation, CitationContent, CitationDescription, CitationSource, CitationTrigger, cn, CodeBlock, CodeBlockContent, CodeBlockLine, Collapsible, CollapsibleContent, Confirmation, ConfirmationAccepted, ConfirmationAction, ConfirmationActions, ConfirmationRejected, ConfirmationRequest, ConfirmationTitle, MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport, Status, SubagentChip, SubagentChipAvatar, SubagentChipName, Suggestion, Suggestions, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea, Tool, ToolContent, ToolHeader, ToolMeta, ToolTitle, useKitLocale, useMessageScroller, type KitLocale } from "@prismshadow/penguin-kit"

type Ask = "why" | "who" | "page"
type Source = "orders" | "notes" | "stock" | "shop"
/** What a step did, what came of it, and the rows it read. */
type Step = [doing: string, done: string, result: string, rows: string[][]]
type Turn = { ask: string; steps?: Step[]; answer: string; claims: [text: string, source: Source][] }

const en = {
  name: "Returns",
  fresh: "Start over",
  helpers: {
    orders: { name: "Orders", steps: [["Reading December’s orders", "Read December’s orders", "1,284", [["All orders", "1,284"], ["Sent back", "97"]]], ["Splitting them by style", "Split them by style", "36 styles", [["Swift boots", "71 of 229"], ["35 other styles", "26 of 1,055"]]]] },
    notes: { name: "Return notes", steps: [["Reading the notes", "Read the notes", "97", [["Newest", "Dec 27"], ["Oldest", "Dec 2"]]], ["Sorting them by reason", "Sorted them by reason", "4 reasons", [["Too small", "64"], ["Changed my mind", "15"], ["Color", "9"], ["Other", "9"]]]] },
    stock: { name: "Warehouse", steps: [["Checking parcels and post", "Checked parcels and post", "no change", [["Days on the way", "2.1, was 2.2"], ["Damaged", "3, was 4"]]], ["Comparing the deliveries", "Compared the deliveries", "2 batches", [["October 6", "300 pairs"], ["December 2", "300 pairs"]]]] },
  } as Record<"orders" | "notes" | "stock", { name: string; steps: Step[] }>,
  boots: "Swift boots",
  rest: "All others",
  said: ["My toes hit the front.", "I’m always a 39. This feels like a 38.", "Lovely boots. One size up, please?"],
  slip: ["Old shape, 255 mm inside", "New shape, 248 mm inside"],
  turns: {
    why: { ask: "Why did returns go up?", answer: "The December batch of Swift boots runs a size small.", claims: [["71 of the 97 pairs sent back are this one style", "orders"], ["Two in three notes say they are too tight", "notes"], ["The new batch has a new shape, 7 mm shorter inside", "stock"]] },
    who: { ask: "Who else will send theirs back?", steps: [["Looking for boots not sent back", "Found boots not sent back", "158 pairs", [["Sold", "229"], ["Sent back", "71"]]], ["Leaving out those past 14 days", "Left out those past 14 days", "46 pairs", [["Past 14 days", "112"], ["Still open", "46"]]]], answer: "46 people can still return them.", claims: [["Their boots came within the last 14 days", "orders"]] },
    page: { ask: "What should the product page say?", steps: [["Reading the product page", "Read the product page", "1 line on size", [["Size", "True to size."]]]], answer: "One line on it is wrong now.", claims: [["The page still tells people to buy their usual size", "shop"]] },
  } as Record<Ask, Turn>,
  sources: { orders: ["orders-december.csv", "Swift boots: 229 sold, 71 returned"], notes: ["Return notes, December", "Too small: 64 of 97"], stock: ["Delivery note, December 2", "New shape. Size 40, 248 mm inside"], shop: ["Product page, Swift boots", "True to size. Buy what you usually wear."] } as Record<Source, [string, string]>,
  chart: "Pairs sent back each week",
  table: ["Size", "Sold", "Sent back", "Share"],
  letter: "Your Swift boots may run a size small. If they pinch, answer this mail and the next size up is on its way, free of charge.",
  ask: { who: ["Write to these 46?", "Send 46 letters", "Don’t send", "46 letters sent", "Nothing was sent"], page: ["Change the product page?", "Change it", "Leave it", "The page now says: This batch runs small. Buy one size up.", "The page stays as it was"] } as Record<"who" | "page", string[]>,
  was: "True to size. Buy what you usually wear.",
  now: "This batch runs small. Buy one size up.",
  looking: "Looking",
  busy: (n: number) => (n ? `${n} still looking` : "Writing it up"),
  stop: "Stop",
  stopped: "Stopped",
  on: "Go on",
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "退货",
    fresh: "从头来",
    helpers: {
      orders: { name: "订单", steps: [["正在读十二月的订单", "读了十二月的订单", "1,284 笔", [["全部订单", "1,284"], ["退回", "97"]]], ["正在按款式拆开", "按款式拆开", "36 款", [["雨燕靴", "229 双退 71"], ["其余 35 款", "1,055 双退 26"]]]] },
      notes: { name: "退货留言", steps: [["正在读留言", "读了留言", "97 条", [["最新", "12 月 27 日"], ["最早", "12 月 2 日"]]], ["正在按原因归类", "按原因归类", "4 类", [["偏小", "64"], ["不想要了", "15"], ["颜色", "9"], ["其他", "9"]]]] },
      stock: { name: "仓库", steps: [["正在查包裹和快递", "查了包裹和快递", "没变化", [["路上天数", "2.1，原先 2.2"], ["破损", "3 件，原先 4 件"]]], ["正在比对进货单", "比对了进货单", "2 批", [["10 月 6 日", "300 双"], ["12 月 2 日", "300 双"]]]] },
    },
    boots: "雨燕靴",
    rest: "其余各款",
    said: ["脚趾顶到头了。", "我一直穿 39，这双像 38。", "靴子好看，能换大一码吗？"],
    slip: ["旧鞋楦，内长 255 毫米", "新鞋楦，内长 248 毫米"],
    turns: {
      why: { ask: "退货为什么多了？", answer: "十二月这批雨燕靴，小了一码。", claims: [["退回的 97 双里，71 双是这一款", "orders"], ["三条留言有两条说挤脚", "notes"], ["新一批换了鞋楦，里面短了 7 毫米", "stock"]] },
      who: { ask: "还有谁会退？", steps: [["正在找没退的靴子", "找了没退的靴子", "158 双", [["卖出", "229"], ["已退", "71"]]], ["正在去掉过了 14 天的", "去掉过了 14 天的", "剩 46 双", [["过了 14 天", "112"], ["还能退", "46"]]]], answer: "46 位客人还能退。", claims: [["他们的靴子都是这 14 天里送到的", "orders"]] },
      page: { ask: "商品页该怎么写？", steps: [["正在读商品页", "读了商品页", "1 句讲尺码", [["尺码", "尺码标准。"]]]], answer: "有一句现在不对了。", claims: [["页面上还在叫人按平时的码买", "shop"]] },
    },
    sources: { orders: ["十二月订单.csv", "雨燕靴：卖出 229 双，退回 71 双"], notes: ["十二月退货留言", "偏小：97 条里 64 条"], stock: ["12 月 2 日进货单", "新鞋楦，40 码，内长 248 毫米"], shop: ["雨燕靴商品页", "尺码标准，按平时的码买。"] },
    chart: "每周退回多少双",
    table: ["尺码", "卖出", "退回", "占比"],
    letter: "您买的雨燕靴可能小了一码。要是挤脚，直接回这封信，我们免费换大一码寄给您。",
    ask: { who: ["给这 46 位写信？", "寄出 46 封", "先不寄", "46 封都寄出了", "一封也没寄"], page: ["改商品页？", "改掉", "先不改", "商品页现在写着：这一批偏小，请买大一码。", "商品页没动"] },
    was: "尺码标准，按平时的码买。",
    now: "这一批偏小，请买大一码。",
    looking: "正在查",
    busy: (n) => (n ? `还有 ${n} 路在查` : "正在写结论"),
    stop: "停下",
    stopped: "停下了",
    on: "接着查",
  },
}

const LOOKS = { orders: ReceiptTextIcon, notes: MessagesSquareIcon, stock: WarehouseIcon }
const WHERE = ["orders", "notes", "stock"] as const
/** When each helper begins and ends its two steps, in ticks of the clock. */
const PACE = { orders: [3, 15, 27], notes: [6, 24, 36], stock: [9, 21, 46] }
const BACK = [[1, 6], [1, 7], [2, 5], [1, 7], [12, 6], [19, 8], [21, 6], [19, 6]]
const SIZES = [[38, 31, 9], [39, 52, 17], [40, 61, 22], [41, 49, 14], [42, 36, 9]]
const BLUE = "#4760ff"
/** When a turn's answer begins, and when all of it is there. */
const start = (id: Ask, turn: Turn) => (id === "why" ? 50 : 4 + turn.steps!.length * 12)
const end = (id: Ask, turn: Turn) => start(id, turn) + 6 + turn.claims.length * 9
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

export default function ReturnsApp({ playing = true, headingLevel }: { playing?: boolean; headingLevel?: 1 | 2 | 3 }) {
  const t = TEXT[useKitLocale()]
  const [asked, setAsked] = React.useState<Ask[]>(["why"])
  const [clock, setClock] = React.useState(() => (still() ? 999 : 0))
  const [stopped, setStopped] = React.useState(false)
  const [round, setRound] = React.useState(0)
  const last = asked.at(-1)!
  const busy = clock < end(last, t.turns[last])
  React.useEffect(() => {
    if (!busy || stopped || !playing) return
    const timer = setInterval(() => React.startTransition(() => setClock((was) => was + 1)), 90)
    return () => clearInterval(timer)
  }, [busy, stopped, playing])
  const ask = (next: Ask[]) => (setAsked(next), setClock(still() ? 999 : 0), setStopped(false))
  const sources = [...new Set(asked.flatMap((id) => t.turns[id].claims.map(([, source]) => source)))]
  const next = (["who", "page"] as const).filter((id) => !asked.includes(id))
  return (
    <div className="@container/app flex h-full flex-col">
      <AppTitleRow title={t.name} headingLevel={headingLevel} buttons={[{ id: "fresh", label: t.fresh, onPress: () => (ask(["why"]), setRound(round + 1)) }]} />
      <MessageScrollerProvider key={round} autoScroll={busy} scrollPreviousItemPeek={0}>
        <MessageScroller className="flex-1">
          <MessageScrollerViewport className="scrollbar-none overscroll-auto">
            <MessageScrollerContent aria-busy={busy && !stopped} className="gap-0">
              {asked.map((id) => (
                <TurnOf key={id} id={id} at={id === last ? clock : 999} stopped={busy && stopped && id === last} sources={sources} />
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      {/* When there is nothing left to stop or to ask, the row goes. */}
      <Collapsible open={busy || next.length > 0}>
        <CollapsibleContent>
          <div className="flex h-16 items-center gap-2 border-t px-5 py-3 @4xl/app:px-8">
            {busy ? (
              <>
                <Status status={stopped ? "stopped" : "running"} className="me-auto">{stopped ? t.stopped : last !== "why" && clock < start(last, t.turns[last]) ? t.looking : t.busy(last === "why" ? WHERE.filter((w) => clock < PACE[w][2]).length : 0)}</Status>
                <Button variant="outline" onClick={() => setStopped(!stopped)}>
                  {stopped ? null : <SquareIcon />}
                  {stopped ? t.on : t.stop}
                </Button>
              </>
            ) : (
              <Suggestions>{next.map((id) => <Suggestion key={id} suggestion={t.turns[id].ask} onClick={() => ask([...asked, id])} />)}</Suggestions>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

/** One question and what came of it: the question in large, who is at work on it, the answer. */
function TurnOf({ id, at, stopped, sources }: { id: Ask; at: number; stopped: boolean; sources: Source[] }) {
  const t = TEXT[useKitLocale()]
  const turn = t.turns[id]
  const from = start(id, turn)
  const done = at >= end(id, turn)
  // The work is followed as it comes; the long answer is then read from its first line.
  const [before] = React.useState(done)
  // Whoever asked goes on at the new question, since the button they were on goes.
  const head = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => void (id !== "why" && head.current!.focus({ preventScroll: true })), [id])
  const { scrollToMessage } = useMessageScroller()
  React.useEffect(() => void (id === "why" && done && !before && scrollToMessage(`${id}-answer`)), [done, before, id, scrollToMessage])
  return (
    <>
      <MessageScrollerItem messageId={id} scrollAnchor>
        <div ref={head} tabIndex={-1} className="bg-[#2b45f5] outline-none px-5 py-5 text-white @4xl/app:px-8 @4xl/app:py-6 dark:bg-[#3450e8]">
          <p className={id === "why" ? "text-4xl font-semibold tracking-tighter @4xl/app:text-8xl [@media(max-height:46rem)]:@4xl/app:text-6xl" : "text-4xl font-semibold tracking-tighter @4xl/app:text-6xl"}>{turn.ask}</p>
          {id === "why" ? (
            <div className="mt-4 grid grid-cols-1 gap-2 @4xl/app:mt-6 @4xl/app:gap-4 @4xl/app:grid-cols-3">
              {WHERE.map((w) => <Helper key={w} who={w} stopped={stopped} far={PACE[w].filter((tick) => at >= tick).length} />)}
            </div>
          ) : null}
        </div>
      </MessageScrollerItem>
      <MessageScrollerItem messageId={`${id}-answer`}>
        <div className="grid grid-cols-1 items-start gap-x-16 gap-y-6 px-5 py-5 empty:hidden @4xl/app:grid-cols-2 @4xl/app:px-8 @4xl/app:py-10">
          <div className="flex min-w-0 flex-col gap-4 empty:hidden">
            {turn.steps?.map((step, i) => (at >= i * 12 + 2 ? <StepOf key={step[1]} step={step} done={at >= i * 12 + 12} stopped={stopped} /> : null))}
            {at >= from ? <p className="text-4xl leading-tight font-semibold tracking-tight break-keep wrap-break-word @6xl/app:text-5xl @6xl/app:leading-tight">{turn.answer}</p> : null}
            <ul className="flex flex-col gap-2 text-lg empty:hidden">
              {turn.claims.map(([text, source], i) => (at >= from + 5 + i * 9 ? <Claim key={text} text={text} index={sources.indexOf(source) + 1} source={t.sources[source]} /> : null))}
            </ul>
          </div>
          {id === "why" ? at >= from ? <Figures drawn={Math.min(5, at - from)} whole={done} /> : null : done ? <Approval id={id} /> : null}
        </div>
      </MessageScrollerItem>
    </>
  )
}

/** One of the three: its steps while they happen, then what it found, drawn as what it is. */
const Helper = React.memo(function Helper({ who, stopped, far }: { who: (typeof WHERE)[number]; stopped: boolean; far: number }) {
  const t = TEXT[useKitLocale()]
  const Look = LOOKS[who]
  const found = far === 3
  return (
    <Card>
      <CardContent className="flex flex-1 flex-col gap-2 @4xl/app:min-h-72 @4xl/app:gap-3 [@media(max-height:46rem)]:@4xl/app:min-h-52">
        <SubagentChip status={found || stopped ? "done" : "running"} render={<div />}>
          <SubagentChipAvatar>
            <Look />
          </SubagentChipAvatar>
          <SubagentChipName>{t.helpers[who].name}</SubagentChipName>
        </SubagentChip>
        {t.helpers[who].steps.map((step, i) => (far > i ? <div key={step[1]} className={i < Math.min(far, 2) - 1 ? "@max-4xl/app:hidden" : undefined}><StepOf step={step} done={far > i + 1} stopped={stopped} /></div> : null))}
        {found ? (
          <div className="mt-auto transition-opacity duration-(--duration-spring-effects-slow) starting:opacity-0">
            {who === "orders" ? (
              <dl className="flex items-end gap-8">
                {[["31%", t.boots, "text-5xl @4xl/app:text-7xl"], ["2%", t.rest, "text-2xl @4xl/app:text-3xl"]].map(([n, name, size]) => (
                  <div key={name} className="flex flex-col-reverse">
                    <dt>{name}</dt>
                    <dd className={`${size} font-semibold tracking-tighter tabular-nums`}>{n}</dd>
                  </div>
                ))}
              </dl>
            ) : who === "notes" ? (
              <BubbleGroup>
                {t.said.map((text, i) => (
                  <Bubble key={text} variant="muted" className={i ? "@max-4xl/app:hidden" : undefined}>
                    <BubbleContent>{text}</BubbleContent>
                  </Bubble>
                ))}
              </BubbleGroup>
            ) : (
              <Change from={t.slip[0]} to={t.slip[1]} />
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
})

/** A step of the work, done, at work or stopped at it. It opens to what was read. */
const StepOf = React.memo(function StepOf({ step: [doing, did, result, rows], done, stopped }: { step: Step; done: boolean; stopped: boolean }) {
  return (
    <Tool state={done ? "output-available" : stopped ? "output-cancelled" : "input-available"}>
      <ToolHeader>
        <ToolTitle>{done ? did : doing}</ToolTitle>
        {done ? <ToolMeta>{result}</ToolMeta> : null}
      </ToolHeader>
      <ToolContent>
        <Rows rows={rows} />
      </ToolContent>
    </Tool>
  )
})

const Change = ({ from, to }: { from: string; to: string }) => (
  <CodeBlock>
    <CodeBlockContent prose>
      <CodeBlockLine variant="removed">{from}</CodeBlockLine>
      <CodeBlockLine variant="added">{to}</CodeBlockLine>
    </CodeBlockContent>
  </CodeBlock>
)

function Rows({ head, rows }: { head?: string[]; rows: (string | number)[][] }) {
  const end = (i: number) => (i ? "text-end tabular-nums" : undefined)
  return (
    <Table>
      {head ? (
        <TableHeader>
          <TableRow>{head.map((cell, i) => <TableHead key={cell} className={end(i)}>{cell}</TableHead>)}</TableRow>
        </TableHeader>
      ) : null}
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row[0]}>{row.map((cell, i) => <TableCell key={i} className={end(i)}>{cell}</TableCell>)}</TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

const Claim = React.memo(function Claim({ text, index, source }: { text: string; index: number; source: [string, string] }) {
  return (
    <li className="transition-opacity duration-(--duration-spring-effects-slow) starting:opacity-0">
      {text}
      <Citation index={index}>
        <CitationTrigger />
        <CitationContent>
          <CitationSource icon={<ReceiptTextIcon />}>{source[0]}</CitationSource>
          <CitationDescription>{source[1]}</CitationDescription>
        </CitationContent>
      </Citation>
    </li>
  )
})

/** The weeks, and then the sizes of the boot that comes back. The chart is drawn a part at a time, before it is shown. */
const Figures = React.memo(function Figures({ drawn, whole }: { drawn: number; whole: boolean }) {
  const t = TEXT[useKitLocale()]
  const locale = useKitLocale()
  const config = { boots: { label: t.boots, color: BLUE }, rest: { label: t.rest, color: "color-mix(in oklab, var(--muted-foreground) 45%, var(--background))" } }
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 transition-opacity duration-(--duration-spring-effects-slow)", !whole && "opacity-0")}>
      <p className="font-medium">{t.chart}</p>
      <ChartContainer config={config} className="aspect-auto h-52 w-full">
        <BarChart accessibilityLayer aria-label={t.chart} data={BACK.map(([boots, rest], i) => ({ week: new Date(2026, 10, 2 + i * 7).toLocaleDateString(locale, { month: "numeric", day: "numeric" }), boots, rest }))}>
          <XAxis dataKey="week" tickLine={false} axisLine={false} tickMargin={8} />
          {drawn > 1 ? <ChartTooltip content={<ChartTooltipContent />} /> : null}
          {drawn > 2 ? <ChartBar dataKey="rest" stackId="back" fill="var(--color-rest)" /> : null}
          {drawn > 3 ? <ChartBar dataKey="boots" stackId="back" fill="var(--color-boots)" radius={[3, 3, 0, 0]} /> : null}
        </BarChart>
      </ChartContainer>
      <ChartKey aria-label={t.chart} items={(["boots", "rest"] as const).map((key) => ({ key, ...config[key] }))} />
      {drawn > 4 ? <Rows head={t.table} rows={SIZES.map(([size, sold, back]) => [size, sold, back, `${Math.round((back / sold) * 100)}%`])} /> : null}
    </div>
  )
})

/** Nothing leaves the shop before somebody says yes: the letter can be written over, the line on the page is shown as a change. */
function Approval({ id }: { id: "who" | "page" }) {
  const t = TEXT[useKitLocale()]
  const [title, yes, no, did, didNot] = t.ask[id]
  const [approved, setApproved] = React.useState<boolean>()
  const [letter, setLetter] = React.useState<string>()
  return (
    <Confirmation state={approved === undefined ? "approval-requested" : "output-available"} approval={{ approved }}>
      <ConfirmationTitle>{title}</ConfirmationTitle>
      <ConfirmationRequest>
        {id === "who" ? (
          <Textarea aria-label={title} value={letter ?? t.letter} onChange={(event) => setLetter(event.target.value)} />
        ) : (
          <Change from={t.was} to={t.now} />
        )}
      </ConfirmationRequest>
      <ConfirmationAccepted>{did}</ConfirmationAccepted>
      <ConfirmationRejected>{didNot}</ConfirmationRejected>
      <ConfirmationActions>
        <ConfirmationAction decision="deny" onClick={() => setApproved(false)}>{no}</ConfirmationAction>
        <ConfirmationAction decision="allow" disabled={letter?.trim() === ""} onClick={() => setApproved(true)}>{yes}</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
