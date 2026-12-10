import { CalendarClockIcon, ChevronRightIcon, CornerDownRightIcon, PaperclipIcon, SparklesIcon } from "lucide-react"

import { Badge, Marker, MarkerContent, MarkerIcon, useKitStrings } from "@prismshadow/penguin-kit"

import { nightlyAudit } from "../blocks/demo-data"

export function MarkerTranscriptNote() {
  const { listSeparator } = useKitStrings()
  return (
    <div className="flex w-full max-w-md flex-col items-start gap-3">
      <Marker variant="border" className="w-full">
        <MarkerIcon>
          <CalendarClockIcon />
        </MarkerIcon>
        <MarkerContent>
          Started by the schedule <span className="text-foreground">Nightly dependency audit</span>
        </MarkerContent>
        <Badge variant="secondary">Cron</Badge>
      </Marker>
      <Marker>
        <MarkerIcon>
          <SparklesIcon />
        </MarkerIcon>
        <MarkerContent>
          Used the skills <span className="text-foreground">{nightlyAudit.skills.join(listSeparator)}</span>
        </MarkerContent>
      </Marker>
      <Marker>
        <MarkerIcon>
          <PaperclipIcon />
        </MarkerIcon>
        <MarkerContent className="min-w-0 truncate">
          Attached <span className="text-foreground font-mono">{nightlyAudit.log.name}</span>{`, ${nightlyAudit.log.mb} MB`}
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
