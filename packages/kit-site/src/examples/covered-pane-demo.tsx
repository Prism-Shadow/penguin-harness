import * as React from "react"

import {
  Button,
  CoveredPane,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function CoveredPaneDemo() {
  const [offline, setOffline] = React.useState(true)
  return (
    <div className="w-full max-w-sm">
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
        <Item variant="outline">
          <ItemContent>
            <ItemTitle>Build machine</ItemTitle>
            <ItemDescription>3 files changed.</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button size="sm" variant="outline" onClick={() => setOffline(true)}>
              Disconnect
            </Button>
          </ItemActions>
        </Item>
      </CoveredPane>
    </div>
  )
}
