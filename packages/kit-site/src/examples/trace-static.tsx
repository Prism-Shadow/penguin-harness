import { GitBranchIcon } from "lucide-react"

import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

export function TraceStatic() {
  return (
    <Trace className="max-w-sm">
      <TraceLine>
        <TraceIcon>
          <GitBranchIcon />
        </TraceIcon>
        <TraceTitle>Created branch</TraceTitle>
        <TraceTarget code>fix/session-list</TraceTarget>
      </TraceLine>
    </Trace>
  )
}
