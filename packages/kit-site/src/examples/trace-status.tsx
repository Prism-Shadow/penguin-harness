import {
  CircleCheckIcon,
  CircleIcon,
  CircleXIcon,
  LoaderCircleIcon,
} from "lucide-react"

import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

// The Field migration's checks (migrateRun.checks): lint failed, the build is running, the tests are next.
export function TraceStatus() {
  return (
    <Trace className="max-w-sm">
      <TraceLine>
        <TraceIcon>
          <CircleCheckIcon />
        </TraceIcon>
        <TraceTitle>Ran</TraceTitle>
        <TraceTarget code>pnpm install</TraceTarget>
      </TraceLine>
      <TraceLine status="error">
        <TraceIcon>
          <CircleXIcon />
        </TraceIcon>
        <TraceTitle>Failed to run</TraceTitle>
        <TraceTarget code>pnpm lint</TraceTarget>
      </TraceLine>
      <TraceLine status="running">
        <TraceIcon>
          <LoaderCircleIcon className="animate-spin" />
        </TraceIcon>
        <TraceTitle>Running</TraceTitle>
        <TraceTarget code>pnpm build</TraceTarget>
      </TraceLine>
      <TraceLine status="pending">
        <TraceIcon>
          <CircleIcon />
        </TraceIcon>
        <TraceTitle>Run</TraceTitle>
        <TraceTarget code>pnpm test</TraceTarget>
      </TraceLine>
    </Trace>
  )
}
