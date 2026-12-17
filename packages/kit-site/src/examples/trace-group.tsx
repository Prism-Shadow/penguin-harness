import { FileTextIcon, SearchIcon, TerminalIcon } from "lucide-react"

import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

// The Vite bump checks pnpm's release-age setting before it installs (bumpViteStory).
export function TraceGroupDemo() {
  return (
    <Trace className="max-w-sm">
      <TraceLine>
        <TraceIcon>
          <SearchIcon />
        </TraceIcon>
        <TraceTitle>Searched for</TraceTitle>
        <TraceTarget code>minimumReleaseAge</TraceTarget>
      </TraceLine>
      <TraceLine>
        <TraceIcon>
          <FileTextIcon />
        </TraceIcon>
        <TraceTitle>Read</TraceTitle>
        <TraceTarget code>pnpm-workspace.yaml</TraceTarget>
      </TraceLine>
      <TraceLine>
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Ran</TraceTitle>
        <TraceTarget code>pnpm install</TraceTarget>
      </TraceLine>
    </Trace>
  )
}
