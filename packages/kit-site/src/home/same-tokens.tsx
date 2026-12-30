import * as React from "react"
import { CheckIcon } from "lucide-react"
import { TooltipHints, cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "../site/prefs"
import { type Build, LIMIT, builds, characters, finished, less, mean, requests } from "./builds"
import { useInSight } from "./in-sight"
import { Title } from "./words"

const [ours, before] = [mean("kit", "tokens"), mean("earlier", "tokens")]
const million = (n: number) => n.toFixed(1)
/** In 万, to the same step as the English number. */
const wan = (n: number) => `${Math.round(n * 10) * 10} 万`

const copy = {
  en: {
    title: "Same tokens, more apps finished.",
    text: `An Agent had at most ${LIMIT} million tokens for each app. Every column is one app it built.`,
    side: { kit: "With Penguin Kit", earlier: "With our earlier guide and components" },
    done: (n: number, of: number) => `${n} of ${of} finished`,
    limit: `The limit, ${LIMIT} million`,
    finished: "Finished",
    stopped: "Stopped at a limit, unfinished",
    build: (b: Build) => `${requests[b.request].en}: ${b.tokens} million tokens, ${b.end === "finished" ? "finished" : b.end === "tokens" ? "stopped at the token limit" : "stopped after 60 minutes"}`,
    mean: `An app took ${million(ours)} million tokens on average, against ${million(before)} million with our earlier guide and components: ${less(ours, before)}% fewer.`,
    css: `${builds.kit.length} apps without a line of CSS. With our earlier components, an app took ${Math.round(mean("earlier", "css")).toLocaleString("en")} lines on average. Page code and CSS together: ${less(characters.kit, characters.earlier)}% fewer characters.`,
    how: "How we counted",
    method: [
      "December 27 to 29, 2026: nine requests, one model (DeepSeek Flash), 15 builds with Penguin Kit and its guide, 18 with our earlier guide and components.",
      "Each build had at most 15 million tokens and 90 minutes (60 for 12 of the earlier builds, which stopped one). “Finished” means the Agent ended by itself before that, with an app that opens. Unfinished builds count in the averages. The limit is checked before each request to the model, so a build can end a little above it.",
      "Tokens are the usage the model’s service reported: input, input read again from the cache (about 96% of all) and output. Lines and characters are page code and CSS, without icons.",
    ],
  },
  zh: {
    title: "同样的 token，|做完的|应用更多。",
    text: `每个应用，Agent 最多用 ${LIMIT}00 万 token。一根柱子是它做的一个应用。`,
    side: { kit: "用 Penguin Kit", earlier: "用我们上一代的指南和组件" },
    done: (n: number, of: number) => `${of} 次做完 ${n} 次`,
    limit: `上限 ${LIMIT}00 万`,
    finished: "做完了",
    stopped: "到了上限，没做完",
    build: (b: Build) => `${requests[b.request].zh}：${Math.round(b.tokens * 100)} 万 token，${b.end === "finished" ? "做完了" : b.end === "tokens" ? "token 到了上限" : "到了 60 分钟"}`,
    mean: `做一个应用，平均用 ${wan(ours)} token，上一代是 ${wan(before)}，少 ${less(ours, before)}%。`,
    css: `${builds.kit.length} 个应用，一行 CSS 都没写；上一代平均每个要写 ${Math.round(mean("earlier", "css"))} 行。页面代码连同 CSS，少写 ${less(characters.kit, characters.earlier)}% 的字符。`,
    how: "怎么数的",
    method: [
      "2026 年 12 月 27 日至 29 日，九个需求，同一个模型（DeepSeek Flash）。用 Penguin Kit 和它的指南做了 15 次，用我们上一代的指南和组件做了 18 次。",
      "每次最多 1500 万 token，90 分钟（上一代有 12 次是 60 分钟，其中一次因此停下）。“做完”指 Agent 在上限之前自己收工，应用能打开。没做完的也算进平均数。上限在每次请求模型之前检查，所以有几次略微超过。",
      "token 按模型服务返回的用量计，包括输入、从缓存重读的输入（约占 96%）和输出。行数和字符数只算页面代码和 CSS，图标不算。",
    ],
  },
} satisfies Record<Lang, unknown>

/** The tallest column fills the picture. */
const TOP = Math.max(...[...builds.kit, ...builds.earlier].map((b) => b.tokens))
/** Those that were finished first, each group from the smallest up. */
const inOrder = (side: keyof typeof builds) => builds[side].toSorted((a, b) => Number(b.end === "finished") - Number(a.end === "finished") || a.tokens - b.tokens)
const hint = (el: Element) => {
  const anchor = el.closest("[data-build]")
  return anchor && { anchor, label: anchor.textContent, side: "top" as const }
}

/** The kit's strongest number, drawn as what it is: every app that was built for the comparison, one column each. */
export function SameTokens() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const place = React.useRef<HTMLDivElement>(null)
  const seen = useInSight(place, 0.3)
  const [grown, setGrown] = React.useState(false)
  if (seen && !grown) setGrown(true)
  return (
    <section className="px-(--site-page-px) pt-24 @5xl/page:pt-40" data-tokens>
      <div className="grid items-end gap-x-12 gap-y-5 @5xl/page:grid-cols-[1fr_auto]">
        <Title>{t.title}</Title>
        <div className="grid gap-y-3 text-lg @5xl/page:max-w-md">
          <p className="text-pretty">{t.text}</p>
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-base">
            <Key className="bg-success">{t.finished}</Key>
            <Key className="bg-muted-foreground/35">{t.stopped}</Key>
          </p>
        </div>
      </div>
      {/* A column is as wide on one side as on the other. */}
      <div ref={place} data-grown={grown || undefined} className="group/builds mt-10 grid gap-x-12 gap-y-14 @4xl/page:grid-cols-[15fr_18fr] @5xl/page:mt-14">
        {(["kit", "earlier"] as const).map((side) => (
          <div key={side} className="flex flex-col">
            <h3 className="text-3xl font-medium tracking-tight tabular-nums @5xl/page:text-4xl">{t.done(finished(side), builds[side].length)}</h3>
            <p className="mt-1 text-lg text-pretty">{t.side[side]}</p>
            <div className="relative mt-auto pt-6">
              <ul className="flex h-72 items-end gap-0.75 border-b @3xl/page:gap-1.5 @5xl/page:h-96">
                {inOrder(side).map((b, i) => (
                  <li key={i} data-build className="flex h-full flex-1 items-end">
                    <span className="sr-only">{t.build(b)}</span>
                    {/* ui-allow hand-box: a column of the picture, as high as its tokens */}
                    <span
                      aria-hidden
                      className={cn(
                        "flex w-full origin-bottom scale-y-0 items-end justify-center overflow-hidden rounded-t-sm pb-2 transition-[scale] duration-(--duration-spring-expressive-slow) ease-(--ease-spring-effects-slow) group-data-grown/builds:scale-y-100 motion-reduce:scale-y-100 motion-reduce:transition-none",
                        b.end === "finished" ? "bg-success text-background" : "bg-muted-foreground/35"
                      )}
                      style={{ height: `${(b.tokens / TOP) * 100}%`, transitionDelay: `${i * 30}ms` }}
                    >
                      {b.end === "finished" ? <CheckIcon className="size-4 @max-3xl/page:hidden" /> : null}
                    </span>
                  </li>
                ))}
              </ul>
              <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-72 @5xl/page:h-96">
                <p className="absolute inset-x-0 border-t border-dashed border-foreground text-sm" style={{ bottom: `${(LIMIT / TOP) * 100}%` }}>
                  <span className="absolute end-0 bottom-full pb-1">{t.limit}</span>
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-10 grid gap-x-12 gap-y-6 text-xl leading-relaxed text-pretty @4xl/page:grid-cols-[15fr_18fr]">
        <p>{t.mean}</p>
        <p>{t.css}</p>
      </div>
      <div className="mt-12 text-sm leading-relaxed text-pretty">
        <h3 className="font-medium">{t.how}</h3>
        <ol className="mt-2 grid list-inside list-decimal gap-x-12 gap-y-3 text-muted-foreground @5xl/page:grid-cols-3">
          {t.method.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </div>
      <TooltipHints resolve={hint} />
    </section>
  )
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={cn("size-3 rounded-xs", className)} />
      {children}
    </span>
  )
}
