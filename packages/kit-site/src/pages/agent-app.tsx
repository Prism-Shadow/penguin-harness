import * as React from "react"
import { useParams } from "react-router"

import { AGENT_APP_RESET, loadAgentApp } from "../site/agent-apps"
import { useKept } from "../site/keep"
import { NothingHere } from "./view"

/** /view/apps/<name>: an app an Agent wrote with the kit, alone in its frame as the App Center opens it. */
export function AgentAppView() {
  const { name = "" } = useParams()
  const App = useKept(`app:${name}`, () => loadAgentApp(name))
  // The home page's stage shows the app over and over, each time as it was at first.
  const [run, setRun] = React.useState(0)
  React.useEffect(() => {
    const reset = () => React.startTransition(() => setRun((n) => n + 1))
    window.addEventListener(AGENT_APP_RESET, reset)
    return () => window.removeEventListener(AGENT_APP_RESET, reset)
  }, [])
  if (!App) return <NothingHere />
  return (
    <div className="min-h-svh" data-view-app={name}>
      <App key={run} />
    </div>
  )
}
