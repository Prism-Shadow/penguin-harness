import * as React from "react"
import { useParams } from "react-router"

import { loadAgentApp } from "../site/agent-apps"
import { NotFound } from "../site/not-found"

/** /view/apps/<name>: an app an Agent wrote with the kit, alone in its frame as the App Center opens it. */
export function AgentAppView() {
  const { name = "" } = useParams()
  const [App, setApp] = React.useState<React.ComponentType | null | undefined>(undefined)
  React.useEffect(() => {
    loadAgentApp(name).then((app) => setApp(() => app))
  }, [name])
  if (App === undefined) return null
  if (App === null) return <NotFound />
  return (
    <div className="min-h-svh" data-view-app={name}>
      <App />
    </div>
  )
}
