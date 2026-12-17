import {
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  RouteIcon,
} from "lucide-react"

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions, testRun } from "../blocks/demo-data"

// The plan of the running session "Migrate settings forms to Field" (demo-data `sessions.migrate`):
// one step per file it changes, all changed by 11:09 (`migrateEvents`), then the `pnpm test` it is
// running now (`testRun.command`, `toolTimes.pnpmTest`).
const [field, settings, fieldTest] = sessions.migrate.files!.map((file) => file.path)
const steps: { id: string; verb: string; target: string; status: "done" | "running" | "pending" }[] = [
  { id: "field", verb: "Update", target: field, status: "done" },
  { id: "test", verb: "Add", target: fieldTest, status: "done" },
  { id: "settings", verb: "Migrate", target: settings, status: "done" },
  { id: "tests", verb: "Run", target: testRun.command, status: "running" },
]

export function PlanBasic() {
  const done = steps.filter((step) => step.status === "done").length

  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <RouteIcon />
            </TraceIcon>
            <TraceTitle>Plan: migrate settings forms to Field</TraceTitle>
            <TraceMeta>{`${done} of ${steps.length} done`}</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {steps.map((step) => (
              <TraceLine
                key={step.id}
                status={step.status === "done" ? undefined : step.status}
              >
                <TraceIcon>
                  {step.status === "done" ? (
                    <CircleCheckIcon />
                  ) : step.status === "running" ? (
                    <CircleDotIcon />
                  ) : (
                    <CircleIcon />
                  )}
                </TraceIcon>
                <TraceTitle>{step.verb}</TraceTitle>
                <TraceTarget code>{step.target}</TraceTarget>
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
