import { CircleCheckIcon, LoaderCircleIcon } from "lucide-react"

import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Tool,
  ToolContent,
  ToolDescription,
  ToolHeader,
  ToolOutput,
  ToolTitle,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { migrateRun, sessions } from "../blocks/demo-data"

// The Field migration on build-box-02: its turn on the settings page, then its checks (migrateRun; 12s is toolTimes.pnpmTest).
const settingsPage = sessions.migrate.files![1]
const fieldTest = sessions.migrate.files![2].path
const [install, lint, build, test] = migrateRun.checks

export function TraceActivityGroup() {
  return (
    <Trace className="max-w-md">
      {/* A settled run of steps folds under one head: what happened and how long it took. */}
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <CircleCheckIcon />
            </TraceIcon>
            <TraceTitle>Worked for 1m 12s</TraceTitle>
            <TraceDescription>3 steps</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            <Reasoning duration={migrateRun.settingsTurn.thoughtSeconds}>
              <ReasoningTrigger />
              <ReasoningContent>The settings page builds its own labels and errors.</ReasoningContent>
            </Reasoning>
            <Tool>
              <ToolHeader>
                <ToolTitle>Read <code className="font-mono">{settingsPage.path}</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Edited <code className="font-mono">{settingsPage.path}</code></ToolTitle>
                <ToolDescription>
                  +{settingsPage.added} −{settingsPage.removed}
                </ToolDescription>
              </ToolHeader>
            </Tool>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {/* While it runs, the head names the current step: the compact form of a work group. */}
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceIcon>
              <LoaderCircleIcon className="animate-spin" />
            </TraceIcon>
            <TraceTitle>Running <code className="font-mono">{test}</code></TraceTitle>
            <TraceDescription>step 4, 12s</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran <code className="font-mono">{install}</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool state="output-error">
              <ToolHeader>
                <ToolTitle>Failed to run <code className="font-mono">{lint}</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran <code className="font-mono">{build}</code></ToolTitle>
              </ToolHeader>
            </Tool>
            <Tool state="input-available">
              <ToolHeader>
                <ToolTitle>Running <code className="font-mono">{test}</code></ToolTitle>
              </ToolHeader>
              <ToolContent>
                <ToolOutput output={`✓ ${fieldTest} (${migrateRun.fieldTests.length} tests)`} />
              </ToolContent>
            </Tool>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
