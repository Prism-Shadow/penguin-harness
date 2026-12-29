import * as React from "react"
import { useLocation } from "react-router"
import { Button } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

/** Where a page's file could not be loaded: says so in its place, with the sidebar still there. */
export function LoadBoundary({ children }: { children: React.ReactNode }) {
  return <Boundary at={useLocation().pathname}>{children}</Boundary>
}

class Boundary extends React.Component<{ at: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidUpdate(before: { at: string }) {
    if (this.state.failed && before.at !== this.props.at) this.setState({ failed: false })
  }
  render() {
    return this.state.failed ? <NotLoaded /> : this.props.children
  }
}

function NotLoaded() {
  const { lang } = usePrefs()
  const t = strings[lang].notLoaded
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <div>
        <h1 className="text-lg font-medium">{t.title}</h1>
        <p className="text-muted-foreground text-pretty">{t.body}</p>
      </div>
      <Button onClick={() => location.reload()}>{t.again}</Button>
    </div>
  )
}
