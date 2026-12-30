import * as React from "react"
import { useLocation } from "react-router"
import { Button, cn } from "@prismshadow/penguin-kit"

import { askSite } from "./ask-again"
import { forgetFailed } from "./keep"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

/** Where a page's file could not be loaded: says so in its place, with the sidebar still there. `whole`: there is no sidebar, the page is the window. */
export function LoadBoundary({ whole = false, children }: { whole?: boolean; children: React.ReactNode }) {
  const at = useLocation().pathname
  // Somebody who goes to a page asks for it, also where it failed as the pointer came near its link.
  const before = React.useRef(at)
  if (before.current !== at) {
    before.current = at
    forgetFailed()
  }
  return (
    <Boundary whole={whole} at={at}>
      {children}
    </Boundary>
  )
}

const RESTARTED = "kit-restarted"

/** After a new version went out, a page of the old one is no longer there: the site starts again, once. */
async function restartIfNew() {
  if ((await askSite()) !== "new" || Date.now() - Number(sessionStorage.getItem(RESTARTED) ?? 0) < 10_000) return
  sessionStorage.setItem(RESTARTED, String(Date.now()))
  location.reload()
}

class Boundary extends React.Component<{ at: string; whole: boolean; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    void restartIfNew()
  }
  componentDidUpdate(before: { at: string }) {
    if (this.state.failed && before.at !== this.props.at) this.setState({ failed: false })
  }
  render() {
    return this.state.failed ? <NotLoaded whole={this.props.whole} /> : this.props.children
  }
}

function NotLoaded({ whole }: { whole: boolean }) {
  const { lang } = usePrefs()
  const t = strings[lang].notLoaded
  const [away, setAway] = React.useState(false)
  // Without a line the browser would put its own page here, and the site would be gone.
  const again = async () => {
    setAway(false)
    if ((await askSite()) === "away") setAway(true)
    else location.reload()
  }
  return (
    <div role="alert" className={cn("flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center", whole && "min-h-svh")}>
      <div>
        <h1 className="text-lg font-medium">{t.title}</h1>
        <p className="text-pretty text-muted-foreground">{away ? strings[lang].part.still : t.body}</p>
      </div>
      <Button onClick={again}>{t.again}</Button>
    </div>
  )
}
