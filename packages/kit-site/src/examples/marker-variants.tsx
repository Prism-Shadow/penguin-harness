import { Marker, MarkerContent } from "@prismshadow/penguin-kit"

export function MarkerVariantsDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Marker>
        <MarkerContent>Explored 4 files</MarkerContent>
      </Marker>
      <Marker variant="separator">
        <MarkerContent>Today</MarkerContent>
      </Marker>
      <Marker variant="border">
        <MarkerContent>Switched to release-candidate</MarkerContent>
      </Marker>
    </div>
  )
}
