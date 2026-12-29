import * as React from "react"
import { useParams } from "react-router"

import { AGENT_APP_READY, AGENT_APP_RESET, loadAgentApp } from "../site/agent-apps"
import { NotFound } from "../site/not-found"

/** /view/apps/<name>: an app an Agent wrote with the kit, alone in its frame as the App Center opens it. */
export function AgentAppView() {
  const { name = "" } = useParams()
  const [App, setApp] = React.useState<React.ComponentType | null | undefined>(undefined)
  React.useEffect(() => {
    loadAgentApp(name).then((app) => setApp(() => app))
  }, [name])
  // The home page's stage shows the app over and over, each time as it was at first.
  const [run, setRun] = React.useState(0)
  React.useEffect(() => {
    const reset = () => React.startTransition(() => setRun((n) => n + 1))
    window.addEventListener(AGENT_APP_RESET, reset)
    return () => window.removeEventListener(AGENT_APP_RESET, reset)
  }, [])
  React.useEffect(() => {
    if (App) window.frameElement?.dispatchEvent(new Event(AGENT_APP_READY))
  }, [App])
  if (App === undefined) return null
  if (App === null) return <NotFound />
  return (
    <div className="min-h-svh" data-view-app={name}>
      <App key={run} />
    </div>
  )
}
