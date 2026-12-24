import * as React from "react"

import { Button, CoveredPane } from "@prismshadow/penguin-kit"

export function CoveredPaneDemo() {
  const [offline, setOffline] = React.useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col rounded-lg border">
      <CoveredPane
        className="h-40"
        cover={
          offline ? (
            <div className="flex flex-col items-center gap-3 text-center text-sm">
              <p className="font-medium">The build machine is offline</p>
              <Button size="sm" variant="outline" onClick={() => setOffline(false)}>
                Reconnect
              </Button>
            </div>
          ) : null
        }
      >
        <div className="flex h-full flex-col items-start justify-between p-4 text-sm">
          <p>3 files changed on the build machine.</p>
          <Button size="sm" variant="outline" onClick={() => setOffline(true)}>
            Disconnect
          </Button>
        </div>
      </CoveredPane>
    </div>
  )
}
