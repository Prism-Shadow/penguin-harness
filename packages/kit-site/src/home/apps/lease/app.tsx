// A lease before signing: the Agent reads it clause by clause, holds it against the law, rewrites what is bad for the tenant, and asks before the letter goes to the landlord.
import * as React from "react"
import { flushSync } from "react-dom"
import { AppTitleRow, Attachment, AttachmentContent, AttachmentMedia, AttachmentTitle, Bubble, BubbleContent, Button, Citation, CitationContent, CitationDescription, CitationTitle, CitationTrigger, CodeBlock, CodeBlockContent, CodeBlockLine, Confirmation, ConfirmationAccepted, ConfirmationAction, ConfirmationActions, ConfirmationRejected, ConfirmationRequest, ConfirmationTitle, FileIcon, Message, MessageContent, MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport, Plan, PlanContent, PlanHeader, PlanProgress, PlanStep, PlanStepTitle, PlanSteps, PlanTitle, PromptInput, PromptInputFooter, PromptInputSubmit, PromptInputTextarea, PromptInputTools, Segmented, SegmentedItem, Tool, ToolContent, ToolHeader, ToolMeta, ToolTarget, ToolTitle, Trace, useIsMobile, useKitLocale, useMessageScroller, type KitLocale } from "@prismshadow/penguin-kit"

/** A clause as it stands; one that is bad for the tenant has what it means, the rule behind that, and other words. */
type Clause = { text: string; why?: string; law?: string; rule?: string; better?: string; ask?: string }

const en = {
  name: "Before you sign",
  again: "Start over",
  file: "lease-mill-lane.pdf",
  first: "I sign on Monday. What in here is bad for me?",
  paper: { title: "Tenancy agreement", landlord: "Landlord", tenant: "Tenant" },
  plan: "Plan",
  steps: ["Read all eight clauses", "Check them against the law", "Find better words", "Write to the landlord"],
  clause: (n: number) => `Clause ${n}`,
  colon: ": ",
  work: { reading: "Reading the lease", read: "Read the lease", marked: "4 of 8 marked", looking: "Looking up", looked: "Looked up" },
  drop: "Leave it as it is",
  take: "Change it after all",
  verdict: (n: number) => (n ? `Don’t sign yet. ${n === 1 ? "One clause has" : `${["Two", "Three", "Four"][n - 2]} clauses have`} to change.` : "Nothing changes. These four stay against you."),
  gain: "The deposit alone comes down by £1,016.",
  tones: ["Friendly", "Plain"],
  open: ["Dear Mr Hale, I like the flat and would love to move in on 10 January. Before I sign, could we change this:", "Mr Hale, before I sign, the lease has to change here:"],
  close: ["Thank you, and I look forward to it. Ada", "Please send me the new version. Ada"],
  letter: { ask: "Send this to Mr Hale?", yes: "Send", no: "Not yet", sent: "Sent to Mr Hale", kept: "Not sent", reopen: "Look at the letter again" },
  after: "It’s with him. Sign when the new lease is here.",
  more: "Add a line to the letter",
  added: "It goes into the letter.",
  goOn: "Go on",
  clauses: [
    { text: "The flat is Flat 5, 12 Mill Lane, Leeds. It is let as a home." },
    { text: "The tenancy starts on 10 January 2027 and runs from month to month." },
    { text: "The rent is £1,200 a month, paid on the 10th." },
    { text: "The deposit is £2,400. The landlord decides at the end whether it is returned.", why: "Two months’ rent is more than a landlord may take. The most is five weeks’, which is £1,384. And what comes off it isn’t his to decide alone.", law: "Tenant Fees Act 2019, Sch. 1(2)", rule: "With a yearly rent under £50,000, a deposit may be five weeks’ rent at most. Anything above it is a prohibited payment.", better: "The deposit is £1,384. It is returned within 10 days of both agreeing what is taken off.", ask: "a deposit of £1,384, returned within 10 days" },
    { text: "All repairs, the boiler included, are arranged and paid for by the tenant.", why: "The building, the heating and the hot water are the landlord’s to keep working. A lease can’t hand that to you.", law: "Landlord and Tenant Act 1985, s. 11", rule: "The landlord keeps in repair the structure and outside of the home, and the installations for water, gas, electricity, heating and hot water.", better: "The landlord repairs the building, the heating and the hot water. The tenant pays for damage they cause.", ask: "you take care of repairs to the building and the boiler" },
    { text: "The landlord may enter the flat at any time.", why: "He has to write to you a day before, and come at a reasonable hour.", law: "Landlord and Tenant Act 1985, s. 11(6)", rule: "The landlord may view the condition of the home at reasonable times of the day and on giving 24 hours’ notice in writing.", better: "The landlord may enter at a reasonable time after 24 hours’ notice in writing.", ask: "visits after 24 hours’ notice in writing" },
    { text: "The tenant doesn’t sublet without the landlord’s consent." },
    { text: "Rent that is late costs £50 for each day.", why: "Fifty pounds a day isn’t allowed. After two weeks he may ask for interest, which on a month’s rent is well under a pound a day.", law: "Tenant Fees Act 2019, Sch. 1(4)", rule: "For rent more than 14 days late, interest at 3% above the Bank of England’s base rate is the most that may be charged.", better: "Rent more than 14 days late costs interest at 3% above the Bank of England’s base rate.", ask: "interest on late rent in place of £50 a day" },
  ] as Clause[],
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "签约之前",
    again: "从头来",
    file: "租房合同.pdf",
    first: "周一签字。哪些对我不利？",
    paper: { title: "房屋租赁合同", landlord: "甲方", tenant: "乙方" },
    plan: "计划",
    steps: ["通读八条", "对照法律", "换个写法", "写信给房东"],
    clause: (n) => `第 ${n} 条`,
    colon: "：",
    work: { reading: "在读合同", read: "读完合同", marked: "8 条标出 4 条", looking: "在查", looked: "查到" },
    drop: "这条不改",
    take: "还是改",
    verdict: (n) => (n ? `先别签，${["", "一", "两", "三", "四"][n]}条要改。` : "一条都没改，这四条还是对你不利。"),
    gain: "光押金就少压 6,400 元。",
    tones: ["客气些", "直接些"],
    open: ["周先生您好，房子我很喜欢，想 1 月 10 日就搬进来。签字之前，想和您商量改几处：", "周先生，签字之前，合同这几处要改："],
    close: ["麻烦您了，等您回信。林禾", "请把改好的合同发我。林禾"],
    letter: { ask: "发给房东周先生？", yes: "发送", no: "先不发", sent: "已发给周先生", kept: "没有发送", reopen: "再看看这封信" },
    after: "信到他那儿了。等新合同来了再签。",
    more: "信里再加一句",
    added: "会写进信里。",
    goOn: "接着看",
    clauses: [
      { text: "房屋为文华苑 3 幢 502 室，两室一厅，用于居住。" },
      { text: "租期一年，自 2027 年 1 月 10 日起。" },
      { text: "租金每月 3,200 元，每月 10 日前支付。" },
      { text: "押金 9,600 元。退租时由甲方决定是否退还。", why: "押了三个月，却没写哪天退、什么情况能扣。法规要求这些都写进合同，不能到时候由他说了算。", law: "住房租赁条例，第十条", rule: "出租人收取押金的，应当在住房租赁合同中约定押金的数额、返还时间以及扣减押金的情形等事项。", better: "押金 3,200 元，交房后 7 日内退还。要扣，由甲方列明损坏和金额。", ask: "押金改为一个月，交房后 7 日内退" },
      { text: "租期内房屋及家电的维修，由乙方负责并付费。", why: "维修本来归房东，除非合同另有约定，这一条就是那个另有约定。签了，热水器坏了也得你掏钱。", law: "民法典，第七百一十二条", rule: "出租人应当履行租赁物的维修义务，但是当事人另有约定的除外。", better: "房屋及家电由甲方负责维修并付费，乙方弄坏的除外。", ask: "房屋和家电由您负责维修" },
      { text: "甲方可以随时进入房屋查看。", why: "租给你以后，他进门要你同意。", law: "住房租赁条例，第九条", rule: "不得擅自进入租赁住房，但是经承租人同意或者依法可以进入的除外。", better: "甲方看房须提前 24 小时与乙方约定，经乙方同意后进入。", ask: "看房提前 24 小时约好" },
      { text: "未经甲方同意，乙方不得转租。" },
      { text: "甲方出售房屋的，本合同即时终止。", why: "房子卖了，租约照样有效，新房东得接着租给你。这一条等于让你随时搬家。", law: "民法典，第七百二十五条", rule: "租赁物在承租人按照租赁合同占有期限内发生所有权变动的，不影响租赁合同的效力。", better: "甲方出售房屋的，本合同继续有效。", ask: "卖房不影响租约" },
    ],
  },
}

/** When each thing happens, in milliseconds from the start; what is said takes as long as its words. */
function timeline(clauses: Clause[], perLetter: number) {
  const bad = clauses.flatMap((clause, i) => (clause.why ? [i] : []))
  const looks = 900 + clauses.length * 320
  let at = looks + bad.length * 650 + 200
  const finds = bad.map((i) => {
    const say = at
    const diff = say + clauses[i].why!.length * perLetter + 250
    at = diff + 1000
    return { i, say, diff }
  })
  return { bad, looks, finds, verdict: at, letter: at + 900 }
}
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

export default function LeaseApp(props: { playing?: boolean; headingLevel?: 1 | 2 | 3 }) {
  return (
    <MessageScrollerProvider autoScroll>
      <Lease {...props} />
    </MessageScrollerProvider>
  )
}

function Lease({ playing = true, headingLevel }: { playing?: boolean; headingLevel?: 1 | 2 | 3 }) {
  const locale = useKitLocale()
  const t = TEXT[locale]
  const perLetter = locale === "zh" ? 34 : 11
  const when = React.useMemo(() => timeline(t.clauses, perLetter), [t, perLetter])
  const [clock, setClock] = React.useState(() => (still() ? Infinity : 0))
  const [stopped, setStopped] = React.useState(false)
  const [dropped, setDropped] = React.useState<number[]>([])
  const [tone, setTone] = React.useState("0")
  const [lines, setLines] = React.useState<{ at: number; text: string }[]>([])
  const [writing, setWriting] = React.useState(false)
  // Whoever pressed a key goes on in the box, since the button they were on goes.
  const box = React.useRef<HTMLTextAreaElement>(null)
  const toBox = (then: () => void) => {
    const keys = document.activeElement?.matches(":focus-visible")
    flushSync(then)
    if (keys) box.current!.focus()
  }
  const [sent, setSent] = React.useState<boolean>()
  const { scrollToMessage, scrollToEnd } = useMessageScroller()
  const done = clock >= when.letter
  const working = !done && !stopped
  React.useEffect(() => {
    if (!working || !playing) return
    const timer = setInterval(() => React.startTransition(() => setClock((n) => n + 60)), 60)
    return () => clearInterval(timer)
  }, [working, playing])
  React.useEffect(() => void (sent !== undefined && scrollToEnd({ behavior: "smooth" })), [sent, scrollToEnd])

  const read = Math.min(t.clauses.length, Math.max(0, Math.floor((clock - 600) / 320)))
  const step = clock < when.looks ? 0 : clock < when.finds[0].say ? 1 : clock < when.verdict ? 2 : sent ? 4 : 3
  const now = when.finds.findLast((f) => clock >= f.say && clock < when.verdict)?.i ?? (read < t.clauses.length ? read : undefined)
  const spoken = when.finds.filter((f) => clock >= f.say).length
  const changes = when.bad.filter((i) => !dropped.includes(i))
  const found = when.finds.filter((f) => clock >= f.diff).length
  const changed = React.useMemo(() => when.bad.slice(0, found).filter((i) => !dropped.includes(i)), [when, found, dropped])
  const drop = React.useCallback((i: number) => setDropped((was) => (was.includes(i) ? was.filter((d) => d !== i) : [...was, i])), [])
  const goTo = React.useCallback((i: number) => void scrollToMessage(`find-${i}`, { behavior: "smooth" }), [scrollToMessage])
  // With nothing to change there is no letter, and the work ends with the third step.
  const none = clock >= when.verdict && !changes.length
  const letter = [t.open[+tone], ...changes.map((i) => t.clause(i + 1) + t.colon + t.clauses[i].ask), ...lines.map((line) => line.text), t.close[+tone]]
  // The plan lies open while it is worked on, where there is room for it, unless somebody folds it.
  const phone = useIsMobile()
  const [plan, setPlan] = React.useState<boolean>()
  const open = plan ?? (!phone && clock < when.letter)
  const restart = () => (setClock(still() ? Infinity : 0), setStopped(false), setDropped([]), setLines([]), setWriting(false), setSent(undefined), setPlan(undefined), scrollToMessage("first"))

  /** What was typed between two moments, so that it stays where it was said. */
  const said = (from: number, to: number) =>
    lines.map(({ at, text }, i) =>
      at < from || at >= to ? null : (
        <React.Fragment key={i}>
          <Said id={`line-${i}`} mine>{text}</Said>
          <Said id={`added-${i}`}>{t.added}</Said>
        </React.Fragment>
      ),
    )

  return (
    <div className="@container/app flex h-full flex-col [--control-on:#ff86bf] [--primary-foreground:#2b0a1c] [--primary:#ff86bf]">
      <AppTitleRow title={t.name} headingLevel={headingLevel} buttons={[{ id: "again", label: t.again, onPress: restart }]} />
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] @4xl/app:grid-cols-[minmax(0,1fr)_minmax(0,31rem)] @4xl/app:grid-rows-[minmax(0,1fr)]">
        <Paper words={t.paper} clauses={t.clauses} read={read} now={now} spoken={when.bad[spoken - 1] ?? -1} changed={changed} nameOf={t.clause} onOpen={goTo} />
        <section className="flex min-h-0 flex-col">
          <Steps t={t} steps={none ? t.steps.slice(0, 3) : t.steps} step={step} stopped={stopped} open={open} onOpen={setPlan} />
          <MessageScroller className="flex-1">
            <MessageScrollerViewport className="overscroll-auto">
              <MessageScrollerContent aria-busy={working} className="gap-7 p-5 @4xl/app:px-8">
                <Said id="first" mine>
                  <Attachment size="sm" className="mb-2">
                    <AttachmentMedia><FileIcon name={t.file} />
                    </AttachmentMedia>
                    <AttachmentContent><AttachmentTitle>{t.file}</AttachmentTitle></AttachmentContent>
                  </Attachment>
                  <span className="block">{t.first}</span>
                </Said>
                <Work t={t} bad={when.bad} read={read} looks={Math.min(when.bad.length * 2, Math.max(0, Math.ceil((clock - when.looks) / 325)))} />
                {none ? null : said(0, when.finds[0].say)}
                {when.finds.map(({ i, say, diff }, n) =>
                  clock < say ? null : (
                    <React.Fragment key={i}>
                      <Find t={t} i={i} n={n + 1} letters={Math.min(t.clauses[i].why!.length, Math.floor((clock - say) / perLetter))} shown={Math.min(3, Math.max(0, Math.ceil((clock - diff + 1) / 60)))} dropped={dropped.includes(i)} sent={!!sent} onDrop={drop} />
                      {none ? null : said(say, when.finds[n + 1]?.say ?? when.verdict)}
                    </React.Fragment>
                  )
                )}
                {clock < when.verdict ? null : (
                  <Said id="verdict">
                    <span className="block font-heading text-4xl leading-tight font-semibold tracking-tight text-balance @4xl/app:text-5xl">{t.verdict(changes.length)}</span>
                    {changes.includes(3) ? <span className="mt-2 block">{t.gain}</span> : null}
                  </Said>
                )}
                {none ? null : said(when.verdict, Infinity)}
                {clock < when.letter || none ? null : (
                  <MessageScrollerItem messageId="letter">
                    <Confirmation state={sent === undefined ? "approval-requested" : sent ? "output-available" : "output-denied"} approval={sent === undefined ? undefined : { id: "letter", approved: sent }}>
                      <ConfirmationTitle>{t.letter.ask}</ConfirmationTitle>
                      <ConfirmationRequest>
                        <Segmented value={tone} onValueChange={(to) => setTone(String(to))} aria-label={t.letter.ask}>
                          {t.tones.map((name, i) => <SegmentedItem key={name} value={String(i)}>{name}</SegmentedItem>)}
                        </Segmented>
                        <div className="mt-3 space-y-1.5 font-serif text-base leading-relaxed">{letter.map((line, i) => <p key={i}>{line}</p>)}</div>
                      </ConfirmationRequest>
                      <ConfirmationAccepted>{t.letter.sent}</ConfirmationAccepted>
                      <ConfirmationRejected>{t.letter.kept}</ConfirmationRejected>
                      <ConfirmationActions>
                        <ConfirmationAction decision="deny" onClick={() => setSent(false)}>{t.letter.no}</ConfirmationAction>
                        <ConfirmationAction decision="allow" onClick={() => setSent(true)}>{t.letter.yes}</ConfirmationAction>
                      </ConfirmationActions>
                    </Confirmation>
                  </MessageScrollerItem>
                )}
                {sent ? <Said id="after">{t.after}</Said> : null}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
          <div className="flex items-center gap-2 px-5 pb-5 @4xl/app:px-8">
            {stopped && !done ? <Button size="lg" onClick={() => toBox(() => setStopped(false))}>{t.goOn}</Button> : null}
            {sent === false && !none ? <Button size="lg" variant="outline" onClick={() => toBox(() => setSent(undefined))}>{t.letter.reopen}</Button> : null}
            {sent !== undefined || (done && none) ? null : (
              <PromptInput inline variant="raised" className="flex-1" onSubmit={({ text }) => (setWriting(false), text.trim() && setLines([...lines, { at: Math.min(clock, when.letter), text: text.trim() }]), undefined)}>
                <PromptInputTextarea ref={box} aria-label={t.more} placeholder={t.more} onChange={(event) => setWriting(event.target.value.trim() !== "")} />
                <PromptInputFooter>
                  <PromptInputTools />
                  <PromptInputSubmit status={working && !writing ? "streaming" : "ready"} onStop={() => toBox(() => setStopped(true))} />
                </PromptInputFooter>
              </PromptInput>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function Said({ id, mine, children }: { id: string; mine?: boolean; children: React.ReactNode }) {
  return (
    <MessageScrollerItem messageId={id} scrollAnchor={mine}>
      <Message align={mine ? "end" : "start"}>
        <MessageContent>
          <Bubble variant={mine ? "default" : "ghost"} className={mine ? undefined : "w-full"}>
            <BubbleContent className={mine ? "text-lg" : "w-full text-lg"}>{children}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}

type Text = typeof en

/** The plan, ticked off as the work goes on. */
const Steps = React.memo(function Steps({ t, steps, step, stopped, open, onOpen }: { t: Text; steps: string[]; step: number; stopped: boolean; open: boolean; onOpen: (open: boolean) => void }) {
  return (
    <div className="border-b px-5 py-3 @4xl/app:px-8">
      <Plan open={open} onOpenChange={onOpen}>
        <PlanHeader>
          <PlanTitle>{open ? t.plan : steps[Math.min(step, steps.length - 1)]}</PlanTitle>
          <PlanProgress done={step} total={steps.length} />
        </PlanHeader>
        <PlanContent>
          <PlanSteps>
            {steps.map((name, i) => (
              <PlanStep key={name} status={i < step ? "done" : i === step && !stopped ? "running" : "pending"}><PlanStepTitle>{name}</PlanStepTitle></PlanStep>
            ))}
          </PlanSteps>
        </PlanContent>
      </Plan>
    </div>
  )
})

/** What the Agent did before it spoke. Each look-up opens to the words of the law; `looks` counts its begin and its end. */
const Work = React.memo(function Work({ t, bad, read, looks }: { t: Text; bad: number[]; read: number; looks: number }) {
  const all = read === t.clauses.length
  return (
    <MessageScrollerItem messageId="work">
      <Trace>
        <Tool state={all ? "output-available" : "input-available"} disabled>
          <ToolHeader>
            <ToolTitle>{all ? t.work.read : t.work.reading}</ToolTitle>
            <ToolMeta>{all ? t.work.marked : t.clause(read + 1)}</ToolMeta>
          </ToolHeader>
        </Tool>
        {bad.slice(0, Math.ceil(looks / 2)).map((i, n) => (
          <Tool key={i} state={looks < n * 2 + 2 ? "input-available" : "output-available"}>
            <ToolHeader>
              <ToolTitle>{looks < n * 2 + 2 ? t.work.looking : t.work.looked}</ToolTitle>
              <ToolTarget>{t.clauses[i].law}</ToolTarget>
              <ToolMeta>{t.clause(i + 1)}</ToolMeta>
            </ToolHeader>
            <ToolContent><p>{t.clauses[i].rule}</p></ToolContent>
          </Tool>
        ))}
      </Trace>
    </MessageScrollerItem>
  )
})

/** One clause that is bad: why, by which law, and the words to put there instead. They come one after the other: `shown` says how many. */
const Find = React.memo(function Find({ t, i, n, letters, shown, dropped, sent, onDrop }: { t: Text; i: number; n: number; letters: number; shown: number; dropped: boolean; sent: boolean; onDrop: (i: number) => void }) {
  const { why, law, rule, text, better } = t.clauses[i]
  return (
    <Said id={`find-${i}`}>
      <span className="block text-2xl font-medium tracking-tight">{t.clause(i + 1)}</span>
      <span className="mt-1 block">
        {why!.slice(0, letters)}
        {shown > 0 ? (
          <Citation index={n}>
            <CitationTrigger />
            <CitationContent><CitationTitle>{law}</CitationTitle><CitationDescription>{rule}</CitationDescription></CitationContent>
          </Citation>
        ) : null}
      </span>
      {shown > 1 ? (
        <CodeBlock className="mt-3">
          <CodeBlockContent prose>
            <CodeBlockLine variant="removed">{text}</CodeBlockLine>
            <CodeBlockLine variant="added">{better}</CodeBlockLine>
          </CodeBlockContent>
        </CodeBlock>
      ) : null}
      {shown > 2 ? <Button variant="outline" className="mt-3" disabled={sent} onClick={() => onDrop(i)}>{dropped ? t.take : t.drop}</Button> : null}
    </Said>
  )
})

/** The lease itself. The ink comes as it is read, the marker goes over what is bad, and better words take the place. */
const Paper = React.memo(function Paper({ words, clauses, read, now, spoken, changed, nameOf, onOpen }: { words: typeof en.paper; clauses: Clause[]; read: number; now?: number; spoken: number; changed: number[]; nameOf: (n: number) => string; onOpen: (i: number) => void }) {
  const box = React.useRef<HTMLDivElement>(null)
  // Where the lease is taller than its place, it goes along with the Agent.
  React.useEffect(() => {
    const line = now === undefined ? undefined : box.current!.querySelectorAll("li")[now]
    if (line) box.current!.scrollTo({ top: line.offsetTop - box.current!.clientHeight / 3, behavior: still() ? "auto" : "smooth" })
  }, [now])
  return (
    <div ref={box} tabIndex={0} aria-label={words.title} role="region" className="relative overflow-y-auto bg-[#ff86bf] p-5 @max-4xl/app:h-64 @4xl/app:order-last @4xl/app:p-8 dark:bg-[#d95f9a]">
      <article className="flex min-h-full flex-col bg-[#fffdfb] p-6 font-serif text-[#2b0a1c] @4xl/app:p-9">
        <p className="text-center text-2xl font-semibold tracking-wide">{words.title}</p>
        <ol className="mt-6 space-y-4 leading-relaxed">
          {clauses.map(({ text, why, better }, i) => (
            <li key={i} className={`flex gap-3 transition-opacity duration-(--duration-spring-effects-slow) ${i < read ? "" : "opacity-35"}`}>
              {/* The number leads to what was said about the clause, once it was. */}
              {why && i <= spoken ? (
                <Button size="icon-xs" shape="pill" className="font-sans tabular-nums" aria-label={nameOf(i + 1)} onClick={() => onOpen(i)}>
                  {i + 1}
                </Button>
              ) : (
                <span className="w-6 shrink-0 text-center tabular-nums">{i + 1}</span>
              )}
              <p>
                <mark className={`bg-transparent bg-linear-to-r from-[#ffb3d6] to-[#ffb3d6] box-decoration-clone bg-no-repeat text-inherit transition-[background-size] duration-(--duration-spring-expressive-slow) ease-(--ease-spring-effects-slow) motion-reduce:transition-none ${why && i < read ? "bg-size-[100%_100%]" : "bg-size-[0%_100%]"}`}>{changed.includes(i) ? better : text}</mark>
              </p>
            </li>
          ))}
        </ol>
        {/* Where the names go, still empty. */}
        <div className="mt-auto flex gap-6 pt-12">{[words.landlord, words.tenant].map((who) => <p key={who} className="flex-1 border-b border-current/40 pb-1">{who}</p>)}</div>
      </article>
    </div>
  )
})
