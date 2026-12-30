import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { pageScroller } from "../site/page-scroller"
import { frameQuery, type Lang, usePrefs } from "../site/prefs"
import { SiteFrame } from "../site/site-frame"
import { NotHere } from "../site/not-here"
import { useInSight } from "./app-place"
import { ROAST_SHOW, type RoastShown } from "./roast-shown"
import { Title, Words } from "./words"

const steps = ["lang", "dark", "phone", "error"] as const
type Step = (typeof steps)[number]

const copy = {
  en: {
    title: "One for a coffee roastery.",
    text: "The chart, the slider and the side with the beans say one and the same thing. Take the gas and try to stay on the line.",
    rest: "The rest goes without saying.",
    frame: "The roaster’s app",
    asked: {
      lang: ["“In Chinese too.”", "The kit’s parts speak both languages. The Agent translates only the shop’s own words."],
      dark: ["“Easy on the eyes at night.”", "Every color of the kit has a light and a dark value of its own."],
      phone: ["“On my phone as well.”", "The same page, laid out for the room it gets."],
      error: ["“If it fails, tell me what to do.”", "What happened, whether it can be saved, and the next step as a button."],
    },
    byDay: "“Readable in daylight.”",
    inHand: "You are holding it.",
  },
  zh: {
    title: "给咖啡|烘焙师的。",
    text: "图表、滑块和豆子那一侧，说的是同一件事。火力交给你，试着跟上那条线。",
    rest: "剩下的，|不用你说。",
    frame: "烘焙师的应用",
    asked: {
      lang: ["「也要有英文。」", "组件自带中英文，Agent 只翻译店里自己的话。"],
      dark: ["「晚上不刺眼。」", "组件的每种颜色，浅色和深色各有一个值。"],
      phone: ["「手机上也能用。」", "还是这一页，按拿到的宽度重新排。"],
      error: ["「出错了，说怎么办。」", "出了什么事，还有没有救，下一步按哪里。"],
    },
    byDay: "「白天也看得清。」",
    inHand: "你手里这个就是。",
  },
} satisfies Record<Lang, { asked: Record<Step, [string, string]> } & Record<string, unknown>>

/**
 * The roaster's app stands still while the words go by: first what it is, then what nobody had to ask for,
 * and the app turns into each of them. Below a wide page it stands over the words.
 */
export function WithoutSaying() {
  const { lang } = usePrefs()
  const t = copy[lang]
  const dark = useDark()
  const [step, at] = useStep()
  const shown = React.useMemo<Omit<RoastShown, "playing">>(
    () => ({
      lang: step === "lang" ? (lang === "zh" ? "en" : "zh") : lang,
      dark: step === "dark" ? !dark : dark,
      phone: step === "phone",
      trouble: step === "error",
    }),
    [step, lang, dark]
  )
  return (
    <section className="mt-24 grid grid-cols-1 border-y @5xl/page:mt-40 @6xl/page:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]" data-without-saying>
      <Words title={t.title} text={t.text} app="roast" className="content-end px-(--site-page-px) py-10 @6xl/page:col-start-2 @6xl/page:min-h-[calc(100svh-var(--shell-row))]" />
      {/* ui-allow hand-size: the app and the words under it share the window's height */}
      <div className="sticky top-0 z-raised h-[min(67svh,38rem)] self-start border-y bg-background @6xl/page:col-start-1 @6xl/page:row-span-2 @6xl/page:row-start-1 @6xl/page:h-[calc(100svh-var(--shell-row))] @6xl/page:border-y-0 @6xl/page:border-e">
        <RoastFrame shown={shown} title={t.frame} />
      </div>
      <div className="px-(--site-page-px) @6xl/page:col-start-2">
        <Title className="pt-14 @3xl/page:text-6xl">{t.rest}</Title>
        {steps.map((s) => {
          const [say, note] = t.asked[s]
          return (
            // ui-allow hand-size: one wish to less than half a window
            <div key={s} ref={at(s)} data-step={s} className="flex min-h-[36svh] flex-col gap-3 pt-6 last:mb-[20svh] @6xl/page:justify-center @6xl/page:pt-0">
              <h3 className={cn("text-3xl leading-tight font-medium tracking-tight text-balance break-keep transition-colors duration-(--duration-spring-effects-slow)", step !== s && "text-muted-foreground", lang === "zh" && "-ms-[0.5em]")}>{s === "dark" && dark ? t.byDay : say}</h3>
              <p className="max-w-sm text-lg text-pretty">
                {s === "phone" ? <span className="sm:hidden">{t.inHand}</span> : null}
                <span className={cn(s === "phone" && "max-sm:hidden")}>{note}</span>
              </p>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** What is on its way isn't asked for again. */
const never = async () => undefined
const base = import.meta.env.BASE_URL.replace(/\/$/, "")

/** The app in a frame of its own, so it has its own light and dark beside a page that keeps its own. It is loaded once and told what to show. */
function RoastFrame({ shown, title }: { shown: Omit<RoastShown, "playing">; title: string }) {
  const prefs = usePrefs()
  const place = React.useRef<HTMLDivElement>(null)
  const frame = React.useRef<HTMLIFrameElement>(null)
  const seen = useInSight(place)
  const [src] = React.useState(() => `${base}/view/roast?${frameQuery(prefs)}`)
  const now = React.useRef<RoastShown>(null)
  const tell = React.useCallback(() => {
    if (now.current) frame.current?.contentWindow?.dispatchEvent(new CustomEvent(ROAST_SHOW, { detail: now.current }))
  }, [])
  React.useLayoutEffect(() => {
    now.current = { ...shown, playing: seen && !matchMedia("(prefers-reduced-motion: reduce)").matches }
    tell()
  }, [shown, seen, tell])
  const app = React.useMemo(() => <SiteFrame ref={frame} title={title} src={src} inTurn part="app" waiting={<NotHere part="app" failed={false} again={never} />} onReady={tell} />, [title, src, tell])
  return (
    <div ref={place} className="size-full">
      {app}
    </div>
  )
}

/** The wish that has come past the middle of the page's box; where the app stands over the words, the one that comes in under it. */
function useStep() {
  const [step, setStep] = React.useState<Step>()
  const boxes = React.useRef(new Map<Step, HTMLElement>())
  const at = React.useCallback((s: Step) => (el: HTMLElement | null) => void (el ? boxes.current.set(s, el) : boxes.current.delete(s)), [])
  React.useEffect(() => {
    const page = pageScroller()!
    let asked = 0
    const look = () => {
      asked = 0
      const view = page.getBoundingClientRect()
      const line = view.top + view.height * (view.width < 1152 ? 0.94 : 0.56)
      setStep(steps.findLast((s) => (boxes.current.get(s)?.getBoundingClientRect().top ?? Infinity) <= line))
    }
    const onScroll = () => {
      asked ||= requestAnimationFrame(look)
    }
    look()
    page.addEventListener("scroll", onScroll, { passive: true })
    addEventListener("resize", onScroll)
    return () => {
      cancelAnimationFrame(asked)
      page.removeEventListener("scroll", onScroll)
      removeEventListener("resize", onScroll)
    }
  }, [])
  return [step, at] as const
}

function useDark() {
  return React.useSyncExternalStore(
    React.useCallback((tell: () => void) => {
      const eye = new MutationObserver(tell)
      eye.observe(document.documentElement, { attributeFilter: ["class"] })
      return () => eye.disconnect()
    }, []),
    () => document.documentElement.classList.contains("dark")
  )
}
