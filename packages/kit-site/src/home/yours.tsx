import * as React from "react"
import { ArrowRightIcon } from "lucide-react"
import { Link } from "react-router"
import { Button, CopyButton, PromptInput, PromptInputTextarea, Suggestion, Suggestions, cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { mainNav } from "../site/site-nav"

const copy = {
  en: {
    first: "The next one",
    for: (who: string) => `is for ${who}.`,
    you: "you",
    who: "Who is it for, and what should it do for them?",
    trades: [
      ["Piano teacher", "a piano teacher", "I teach piano. Show me who comes today, what they are practising and who still owes me."],
      ["Beekeeper", "a beekeeper", "I keep nine hives. Tell me which one to open next and what I saw the last time."],
      ["Bike shop", "a bike shop", "I run a bike shop. Show me which bikes go out today and which parts are missing."],
      ["Choir", "a choir", "I lead a choir of forty. Show me who can sing on Sunday and which voice is short."],
    ],
    tell: "Tell your coding agent",
    line: ["Read ", " and use Penguin Kit to build this app: "],
    take: "Copy for your agent",
    npm: "Not on npm yet.",
    install: "Install it from the repository",
    look: "Or look around first",
  },
  zh: {
    first: "下一个，",
    for: (who: string) => `给${who}的。`,
    you: "你",
    who: "给谁用，替他做什么？",
    trades: [
      ["钢琴老师", "钢琴老师", "我教钢琴。今天谁来上课，在练什么曲子，谁的学费还没交，打开就能看到。"],
      ["养蜂人", "养蜂人", "我有九箱蜂。告诉我接下来该开哪一箱，上次开箱看到了什么。"],
      ["修车铺", "修车铺", "我开自行车修理铺。今天要交哪几辆，还缺哪些零件，一眼看清。"],
      ["合唱团", "合唱团", "我带一个四十人的合唱团。周日谁能来，哪个声部人不够，替我数好。"],
    ],
    tell: "对你的编程 Agent 说",
    line: ["读一下 ", "，用 Penguin Kit 做这个应用："],
    take: "复制给你的 Agent",
    npm: "还没有发布到 npm，",
    install: "从仓库安装",
    look: "也可以先逛逛",
  },
} satisfies Record<Lang, unknown>

/** The walls of the empty shop, one paint for each trade; whoever writes their own wish has the first. */
const PAINT = ["bg-[#7fd8bd] dark:bg-[#0c4a3b]", "bg-[#ffb067] dark:bg-[#6b3508]", "bg-[#93caf7] dark:bg-[#123f66]", "bg-[#cdb6f7] dark:bg-[#44297a]"]

/** The last place on the walk is empty: what the reader wishes for goes in, and comes out as the sentence for their Agent. */
export function Yours() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const [wish, setWish] = React.useState<string>()
  const origin = new URL(import.meta.env.BASE_URL, location.origin).href
  const [trade, setTrade] = React.useState(0)
  const [, who, example] = t.trades[trade]
  const said = wish ?? example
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
          <PromptInputTextarea aria-labelledby="wish" value={said} onChange={(event) => setWish(event.target.value)} className="min-h-24 text-xl leading-relaxed @3xl/page:text-2xl @3xl/page:leading-relaxed" />
        </PromptInput>
        <Suggestions className="mt-3 flex-wrap">
          {t.trades.map(([name], i) => (
            <Suggestion
              key={name}
              suggestion={name}
              onClick={() => {
                setTrade(i)
                setWish(undefined)
              }}
            />
          ))}
        </Suggestions>
        <div className="mt-14 grid items-end gap-x-12 gap-y-6 border-t border-foreground/20 pt-8 @3xl/page:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h3 className="font-medium">{t.tell}</h3>
            <p className="mt-2 max-w-2xl text-lg leading-relaxed text-pretty">
              {t.line[0]}
              <span className="wrap-anywhere">{origin}skills.md</span>
              {t.line[1]}
              {said}
            </p>
          </div>
          <CopyButton value={`${t.line[0]}${origin}skills.md${t.line[1]}${said}`} size="lg" variant="default">
            {t.take}
          </CopyButton>
        </div>
        <p className="mt-6 text-sm">
          {t.npm}
          {lang === "en" ? " " : null}
          <Link to="/docs/installation" className="kit-link">
            {t.install}
          </Link>
        </p>
      </div>
      </section>
      <nav aria-labelledby="look" className="mx-auto w-full max-w-5xl px-(--site-page-px) py-16 @5xl/page:px-0">
          <h2 id="look" className="text-lg">{t.look}</h2>
          <ul className="mt-3 grid grid-cols-2 gap-x-8 @3xl/page:grid-cols-4">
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
