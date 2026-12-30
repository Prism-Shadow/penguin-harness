import { useParams } from "react-router"

import { loadAgentApp } from "../site/agent-apps"
import { useKept } from "../site/keep"
import { NothingHere } from "./view"

/** /view/apps/<name>: an app an Agent wrote with the kit, alone in its frame as the App Center opens it. */
export function AgentAppView() {
  const { name = "" } = useParams()
  const App = useKept(`app:${name}`, () => loadAgentApp(name))
  if (!App) return <NothingHere />
  return (
    <div className="min-h-svh" data-view-app={name}>
      <App />
    </div>
  )
}
