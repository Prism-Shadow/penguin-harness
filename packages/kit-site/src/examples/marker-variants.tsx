import { Marker, MarkerContent } from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

export function MarkerVariantsDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Marker>
        <MarkerContent>{`Explored ${tokenRefresh.reads.length} files`}</MarkerContent>
      </Marker>
      <Marker variant="separator">
        <MarkerContent>Today</MarkerContent>
      </Marker>
      <Marker variant="border">
        <MarkerContent>
          Switched to <span className="font-mono">{tokenRefresh.branch}</span>
        </MarkerContent>
      </Marker>
    </div>
  )
}
