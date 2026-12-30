import * as React from "react"
import { KitProvider, cn } from "@prismshadow/penguin-kit"

import RoastApp from "../home/apps/roast/app"
import { ROAST_SHOW, type RoastShown } from "../home/roast-shown"
import { usePrefs } from "../site/prefs"

/** Drawn again only for what concerns it: light and dark, and the width, are the page's. */
const App = React.memo(RoastApp)

/** /view/roast: the roaster's app in the home page's frame, in the language, light and width the page asks for. */
export function RoastView() {
  const { lang } = usePrefs()
  const [shown, setShown] = React.useState<RoastShown>()
  const place = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    // Not urgent: the reader is scrolling while it changes.
    const show = (event: Event) => React.startTransition(() => setShown((event as CustomEvent<RoastShown>).detail))
    addEventListener(ROAST_SHOW, show)
    return () => removeEventListener(ROAST_SHOW, show)
  }, [])
  const look = shown && [shown.lang, shown.dark, shown.phone].join()
  const last = React.useRef(look)
  React.useLayoutEffect(() => {
    if (shown) document.documentElement.classList.toggle("dark", shown.dark)
    // As the kit has a page change: what comes is there at once, and rises from 60% to its full strength.
    if (last.current && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      place.current!.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: parseFloat(getComputedStyle(place.current!).getPropertyValue("--duration-spring-effects-slow")) || 300, easing: "ease-out" })
    last.current = look
  }, [look])
  return (
    <KitProvider locale={shown?.lang ?? lang}>
      <div className={cn("grid h-svh overflow-hidden", shown?.phone && "sm:place-items-center sm:bg-muted sm:py-6 [@media(max-height:34rem)]:sm:py-0")}>
        {/* ui-allow hand-size: as high as a phone, or as the frame lets it */}
        <div ref={place} className={cn("h-full min-h-0 min-w-0 bg-background", shown?.phone && "sm:h-[min(48rem,100%)] sm:w-96 sm:overflow-hidden sm:rounded-3xl sm:ring-1 sm:ring-foreground/12")}>
          <App playing={shown?.playing ?? false} trouble={shown?.trouble} />
        </div>
      </div>
    </KitProvider>
  )
}
