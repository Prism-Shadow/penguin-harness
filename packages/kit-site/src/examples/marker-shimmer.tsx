import { Marker, MarkerContent } from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

export function MarkerShimmerDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Marker role="status">
        <MarkerContent className="shimmer">Thinking…</MarkerContent>
      </Marker>
      <Marker variant="separator" role="status">
        <MarkerContent className="shimmer">{`Reading ${tokenRefresh.reads.length} files`}</MarkerContent>
      </Marker>
    </div>
  )
}
