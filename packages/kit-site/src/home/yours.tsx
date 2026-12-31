import * as React from "react"
import { ArrowRightIcon } from "lucide-react"
import { Link } from "react-router"
import { Button, CopyButton, PromptInput, PromptInputTextarea, Suggestion, Suggestions, cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { DOWNLOAD } from "../site/repository"
import { mainNav } from "../site/site-nav"

const copy = {
  en: {
    first: "The next one",
    for: (who: string) => `is for ${who}.`,
    you: "you",
    who: "What should it do?",
    trades: [
      ["Expenses", "the expense report", "at the end of the month the Agent goes through my receipts, picks out what doesn’t add up, and asks me before it hands anything in."],
      ["Piano teacher", "a piano teacher", "who comes today, what they are practising and who still owes me."],
      ["Inbox", "the support inbox", "every morning the Agent sorts the mail of the night and writes the answers. None goes out before I have read it."],
      ["Bike shop", "a bike shop", "which bikes go out today and which parts are missing."],
    ],
    empty: "Write what you want first.",
    tell: "Tell the Agent in PenguinHarness",
    make: "Build me a page: ",
    take: "Copy for the Agent",
    none: "No PenguinHarness yet?",
    download: "Download it",
    look: "Look around",
  },
  zh: {
    first: "下一个，",
    for: (who: string) => `给${who}的。`,
    you: "你",
    who: "它要做什么？",
    trades: [
      ["报销", "月底报销", "月底了，Agent 一张一张看发票，对不上的挑出来，交给财务之前先问我。"],
      ["钢琴老师", "钢琴老师", "今天谁来上课，在练什么曲子，谁的学费还没交。"],
      ["客服信箱", "客服信箱", "每天早上，Agent 把夜里的来信分好类，回信写好，我看过再发。"],
      ["修车铺", "修车铺", "今天要交哪几辆自行车，还缺哪些零件。"],
    ],
    empty: "先写下你想要的页面。",
    tell: "在 PenguinHarness 里对 Agent 说",
    make: "搓一个页面：",
    take: "复制给 Agent",
    none: "还没有 PenguinHarness？",
    download: "去官网下载",
    look: "逛逛",
  },
} satisfies Record<Lang, unknown>

/** The walls of the empty shop, one paint for each example; whoever writes their own wish has the first. */
const PAINT = ["bg-kind-3/40", "bg-kind-2/40", "bg-kind-1/40", "bg-kind-4/40"]

/** The last place on the walk is empty: what the reader wishes for goes in, and comes out as the sentence for the Agent. */
export function Yours() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [wish, setWish] = React.useState<string>()
  const [trade, setTrade] = React.useState(0)
  const [, who, example] = t.trades[trade]
  const said = wish ?? example
  const empty = said.trim() === ""
  const box = React.useRef<HTMLTextAreaElement>(null)
  const sentence = t.make + said.trim()
  return (
    <>
      <section className={cn("mt-24 px-(--site-page-px) py-14 transition-[background-color] duration-(--duration-spring-effects-slow) @5xl/page:mt-40 @5xl/page:py-24", PAINT[trade])}>
      <div className="mx-auto max-w-5xl">
        <h2 className="font-heading text-5xl leading-[1.1] font-semibold tracking-tighter @3xl/page:text-8xl @3xl/page:leading-[1.05]">
          <span className="block">{t.first}</span>
          <span className="block">{t.for(wish === undefined ? who : t.you)}</span>
        </h2>
        <p id="wish" className="mt-10 text-lg">
          {t.who}
        </p>
        <PromptInput variant="raised" className="mt-3" onSubmit={() => false}>
          <PromptInputTextarea ref={box} aria-labelledby="wish" value={said} onChange={(event) => setWish(event.target.value)} className="text-xl leading-relaxed @3xl/page:text-2xl @3xl/page:leading-relaxed" />
        </PromptInput>
        <Suggestions className="mt-3 flex-wrap">
          {t.trades.map(([name], i) => (
            <Suggestion
              key={name}
              suggestion={name}
              onClick={() => {
                // Written in as by hand, so that the browser's own Undo brings the reader's words back.
                if (wish !== undefined) {
                  box.current!.focus()
                  box.current!.select()
                  document.execCommand("insertText", false, t.trades[i][2])
                }
                setTrade(i)
                setWish(undefined)
              }}
            />
          ))}
        </Suggestions>
        <div className="mt-14 grid grid-cols-1 items-end gap-x-12 gap-y-6 border-t border-foreground/20 pt-8 @3xl/page:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h3 className="font-medium">{t.tell}</h3>
            <p className="mt-2 max-w-2xl text-lg leading-relaxed text-pretty wrap-anywhere">
              {empty ? <span className="text-muted-foreground">{t.empty}</span> : sentence}
            </p>
          </div>
          <CopyButton disabled={empty} value={sentence} size="lg" variant="default">
            {t.take}
          </CopyButton>
        </div>
        <p className="mt-6 text-sm">
          {t.none}
          {lang === "en" ? " " : null}
          <a href={DOWNLOAD} className="kit-link">
            {t.download}
          </a>
        </p>
      </div>
      </section>
      <nav aria-label={t.look} className="mx-auto w-full max-w-5xl px-(--site-page-px) py-16 @5xl/page:px-0">
          <ul className="grid gap-x-8 @2xs/page:grid-cols-2 @3xl/page:grid-cols-4">
            {mainNav(lang)
              .filter((n) => n.count && n.key !== "gallery")
              .map((n) => (
                <li key={n.key} className="border-t py-2">
                  <Button variant="link" size="lg" className="w-full justify-start gap-3 text-foreground" nativeButton={false} render={<Link to={n.to} />}>
                    <span>{n.label}</span>
                    <span className="text-muted-foreground tabular-nums">{n.count}</span>
                    <ArrowRightIcon className="ms-auto" />
                  </Button>
                </li>
              ))}
          </ul>
      </nav>
    </>
  )
}
