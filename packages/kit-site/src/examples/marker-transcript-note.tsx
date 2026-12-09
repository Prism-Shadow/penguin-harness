import { CalendarClockIcon, ChevronRightIcon, CornerDownRightIcon, PaperclipIcon, SparklesIcon } from "lucide-react"

import { Badge, Marker, MarkerContent, MarkerIcon } from "@prismshadow/penguin-kit"

export function MarkerTranscriptNote() {
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <Marker variant="border" className="w-full">
        <MarkerIcon>
          <CalendarClockIcon />
        </MarkerIcon>
        <MarkerContent>
          Started by the schedule <span className="text-foreground">Nightly dependency check</span>
        </MarkerContent>
        <Badge variant="secondary">Cron</Badge>
      </Marker>
      <Marker>
        <MarkerIcon>
          <SparklesIcon />
        </MarkerIcon>
        <MarkerContent>
          Used the skills <span className="text-foreground">release-notes, changelog</span>
        </MarkerContent>
      </Marker>
      <Marker>
        <MarkerIcon>
          <PaperclipIcon />
        </MarkerIcon>
        <MarkerContent className="min-w-0 truncate">
          Attached <span className="text-foreground font-mono">build.log</span>, 2.4 MB
        </MarkerContent>
      </Marker>
      <Marker render={<button type="button" />}>
        <MarkerIcon>
          <CornerDownRightIcon />
        </MarkerIcon>
        <MarkerContent>
          Handed off from <span className="text-foreground">Fix flaky e2e in session list</span>
        </MarkerContent>
        <MarkerIcon>
          <ChevronRightIcon />
        </MarkerIcon>
      </Marker>
    </div>
  )
}
