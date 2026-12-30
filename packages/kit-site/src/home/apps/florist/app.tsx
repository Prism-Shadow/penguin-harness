// A florist's order: the bunch stands on one side as it grows, what goes into it on the other.
import * as React from "react"
import { AnimatedNumber, AppTitleRow, Button, Field, FieldLabel, Input, NumberInput, PictureChoice, PictureChoiceLabel, PictureChoiceMedia, PictureChoices, useKitLocale, type KitLocale } from "@prismshadow/penguin-kit"

import { Bouquet, Flower, papers, type Kind, type Paper, type Stem } from "./art"

const KINDS: { kind: Kind; price: number }[] = [
  { kind: "peony", price: 22 },
  { kind: "ranunculus", price: 12 },
  { kind: "tulip", price: 9 },
  { kind: "anemone", price: 14 },
  { kind: "cornflower", price: 5 },
  { kind: "scabiosa", price: 8 },
  { kind: "eucalyptus", price: 6 },
]
const PAPERS: Paper[] = ["cream", "navy", "brick", "moss"]

const en = {
  name: "Bunch",
  fresh: "Start over",
  who: "For Lena’s birthday",
  when: "Collected today at 16:30",
  flowers: { peony: "Peony", ranunculus: "Ranunculus", tulip: "Tulip", anemone: "Anemone", cornflower: "Cornflower", scabiosa: "Scabious", eucalyptus: "Eucalyptus" } as Record<Kind, string>,
  papers: { cream: "Cream", navy: "Navy", brick: "Brick", moss: "Moss" } as Record<Paper, string>,
  paper: "Paper",
  money: "$",
  card: "On the card",
  words: "Happy birthday, Lena",
  stems: (n: number, cost: string) => `${n === 1 ? "1 stem" : `${n} stems`} ${cost}`,
  wrap: (cost: string) => `Paper ${cost}`,
  full: (n: number) => `${n} stems is all a hand can hold.`,
  tie: "Tie it",
  untie: "Untie",
  take: "Press a flower to take it out.",
}
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "花束",
    fresh: "重新来",
    who: "小满的生日花",
    when: "今天 16:30 来取",
    flowers: { peony: "芍药", ranunculus: "花毛茛", tulip: "郁金香", anemone: "银莲花", cornflower: "矢车菊", scabiosa: "蓝盆花", eucalyptus: "尤加利" },
    papers: { cream: "米白", navy: "藏蓝", brick: "砖红", moss: "苔绿" },
    paper: "包装纸",
    money: "¥",
    card: "卡片上写",
    words: "小满，生日快乐",
    stems: (n, cost) => `${n} 枝 ${cost}`,
    wrap: (cost) => `包装纸 ${cost}`,
    full: (n) => `一把最多 ${n} 枝。`,
    tie: "扎好",
    untie: "解开",
    take: "点哪枝，抽哪枝。",
  },
}

/** What the florist puts in, one after the other, until somebody else takes over. */
const FIRST: Kind[] = ["peony", "eucalyptus", "anemone", "eucalyptus", "ranunculus", "cornflower"]
const THEN: Kind[] = ["peony", "tulip", "eucalyptus", "scabiosa", "anemone", "ranunculus", "eucalyptus", "peony", "cornflower", "tulip", "scabiosa", "peony", "anemone", "ranunculus", "cornflower", "tulip", "scabiosa"]
const MOST = 34
/** What the paper costs. */
const WRAP = 18

/** The new stem takes the innermost place that is free. */
function put(stems: Stem[], kind: Kind): Stem[] {
  const branch = kind === "eucalyptus"
  const taken = new Set(stems.filter((s) => (s.kind === "eucalyptus") === branch).map((s) => s.slot))
  let slot = 0
  while (taken.has(slot)) slot++
  return [...stems, { id: Math.max(0, ...stems.map((s) => s.id)) + 1, kind, slot }]
}
const bunch = (kinds: Kind[]) => kinds.reduce<Stem[]>(put, [])
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

export default function FloristApp({ headingLevel }: { headingLevel?: 1 | 2 | 3 }) {
  const t = TEXT[useKitLocale()]
  const [stems, setStems] = React.useState(() => bunch(still() ? [...FIRST, ...THEN] : FIRST))
  const [paper, setPaper] = React.useState<Paper>("navy")
  const [tied, setTied] = React.useState(still)
  const [words, setWords] = React.useState<string>()
  const [mine, setMine] = React.useState(false)

  // The bunch grows by itself and is tied, or until somebody touches it.
  const next = THEN[stems.length - FIRST.length]
  React.useEffect(() => {
    if (mine) return
    const timer = setTimeout(() => (next ? setStems((was) => put(was, next)) : setTied(true)), next ? 330 : 700)
    return () => clearTimeout(timer)
  }, [mine, next, stems])

  const count = (kind: Kind) => stems.filter((s) => s.kind === kind).length
  const set = React.useCallback(
    (kind: Kind, to: number) =>
      setStems((was) => {
        let now = was
        while (now.length < MOST && now.filter((s) => s.kind === kind).length < to) now = put(now, kind)
        while (now.filter((s) => s.kind === kind).length > to) {
          const last = now.findLast((s) => s.kind === kind)
          now = now.filter((s) => s !== last)
        }
        return now
      }),
    []
  )
  const take = React.useCallback((id: number) => setStems((was) => was.filter((s) => s.id !== id)), [])
  const cost = KINDS.reduce((sum, k) => sum + k.price * count(k.kind), 0)
  const wrap = stems.length ? WRAP : 0
  const full = stems.length >= MOST

  return (
    <div className="@container/app flex h-full flex-col" onPointerDown={() => setMine(true)} onKeyDown={() => setMine(true)}>
      <AppTitleRow title={t.name} headingLevel={headingLevel} buttons={[{ id: "fresh", label: t.fresh, onPress: () => (setStems([]), setTied(false)) }]} />
      <div className="grid min-h-0 flex-1 grid-cols-1 @2xl/app:grid-cols-[minmax(0,1fr)_21rem] @2xl/app:grid-rows-[minmax(0,1fr)]">
        <section className="relative flex flex-col overflow-hidden bg-[#ffcf3f] text-[#2a1d00] @max-2xl/app:h-104 dark:bg-[#eab52a]">
          <div className="px-5 pt-4 @max-2xl/app:pe-36 @4xl/app:px-7 @4xl/app:pt-6">
            <p className="text-2xl font-medium @4xl/app:text-4xl">{t.who}</p>
            <p className="mt-1 @4xl/app:text-lg">{t.when}</p>
          </div>
          <div className="relative min-h-0 flex-1">
            <Bouquet stems={stems} paper={paper} tied={tied} onTake={take} className="absolute inset-0 size-full" />
          </div>
          <p className="absolute start-7 bottom-6 max-w-40 text-sm @max-4xl/app:hidden">{t.take}</p>
          {/* ui-allow hand-box: the card that goes with the flowers, with the words as they are typed */}
          <p className="absolute end-4 top-4 max-w-32 rotate-3 rounded-md bg-white px-3 py-2 font-serif leading-snug wrap-break-word @2xl/app:top-auto @2xl/app:bottom-4 @4xl/app:end-8 @4xl/app:bottom-8 @4xl/app:max-w-40 @4xl/app:px-4 @4xl/app:py-3 @4xl/app:text-lg">{words ?? t.words}</p>
        </section>
        <section className="flex min-h-0 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 @2xl/app:p-5">
          <ul className="flex flex-col divide-y">
            {KINDS.map(({ kind, price }) => (
              <Row key={kind} kind={kind} name={t.flowers[kind]} price={`${t.money}${price}`} count={count(kind)} full={full} onSet={set} />
            ))}
          </ul>
          <div>
            <p id="paper" className="mb-2 text-sm font-medium">{t.paper}</p>
            <PictureChoices aria-labelledby="paper" value={paper} onValueChange={(to) => setPaper(to as Paper)} className="grid-cols-4">
              {PAPERS.map((p) => (
                <PictureChoice key={p} value={p}>
                  <PictureChoiceMedia className="h-10" style={{ background: `linear-gradient(118deg, ${papers[p][0]} 58%, ${papers[p][1]} 58%)` }}>
                    <span />
                  </PictureChoiceMedia>
                  <PictureChoiceLabel>{t.papers[p]}</PictureChoiceLabel>
                </PictureChoice>
              ))}
            </PictureChoices>
          </div>
          <Field>
            <FieldLabel htmlFor="card-words">{t.card}</FieldLabel>
            <Input id="card-words" maxLength={40} value={words ?? t.words} onChange={(event) => setWords(event.target.value)} />
          </Field>
          </div>
          {/* The sum and the button stay in sight, however low the window is. */}
          <div className="flex items-end justify-between gap-3 border-t p-4 @2xl/app:px-5">
            <div>
              <p className="text-4xl leading-none font-medium tabular-nums">
                <AnimatedNumber value={cost + wrap} formatter={(n) => `${t.money}${Math.round(n)}`} />
              </p>
              <p className="mt-1.5 flex flex-wrap gap-x-3 text-sm text-muted-foreground tabular-nums">
                <span>{t.stems(stems.length, `${t.money}${cost}`)}</span>
                <span>{t.wrap(`${t.money}${wrap}`)}</span>
              </p>
              <p role="status" className="text-sm">
                {full ? t.full(MOST) : null}
              </p>
            </div>
            <Button size="lg" variant={tied ? "outline" : "default"} className="min-w-28" disabled={stems.length === 0} onClick={() => setTied(!tied)}>
              {tied ? t.untie : t.tie}
            </Button>
          </div>
        </section>
      </div>
    </div>
  )
}

/** One kind of flower. Only the row whose number changes is drawn again. */
const Row = React.memo(function Row({ kind, name, price, count, full, onSet }: { kind: Kind; name: string; price: string; count: number; full: boolean; onSet: (kind: Kind, to: number) => void }) {
  return (
    <li className="flex items-center gap-3 py-1.5 first:pt-0">
      <Flower kind={kind} className="size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{name}</p>
        <p className="text-sm text-muted-foreground">{price}</p>
      </div>
      <NumberInput aria-label={name} className="w-28" min={0} max={full ? count : MOST} value={count} onValueChange={(to) => onSet(kind, to ?? 0)} />
    </li>
  )
})
