import { CircleCheckIcon, LoaderCircleIcon } from "lucide-react"

import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Tool,
  ToolContent,
  ToolHeader,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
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

import { migrateRun, sessions } from "../blocks/demo-data"

// The Field migration on build-box-02: its turn on the settings page, then its checks (migrateRun; 12s is toolTimes.pnpmTest).
const settingsPage = sessions.migrate.files![1]
const fieldTest = sessions.migrate.files![2].path
const [install, lint, build, test] = migrateRun.checks

export function TraceActivityGroup() {
  return (
    <Trace className="max-w-md">
      {/* A settled run of steps folds under one head: what happened and how long it took. */}
      <TraceCollapsible variant="group">
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <CircleCheckIcon />
            </TraceIcon>
            <TraceTitle>Worked for 1m 12s</TraceTitle>
            <TraceMeta>3 steps</TraceMeta>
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
                <ToolTitle>Read</ToolTitle>
                <ToolTarget code>{settingsPage.path}</ToolTarget>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Edited</ToolTitle>
                <ToolTarget code>{settingsPage.path}</ToolTarget>
                <ToolMeta>
                  +{settingsPage.added} −{settingsPage.removed}
                </ToolMeta>
              </ToolHeader>
            </Tool>
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      {/* While it runs, the head names the current step: the compact form of a work group. */}
      <TraceCollapsible variant="group">
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceIcon>
              <LoaderCircleIcon className="animate-spin" />
            </TraceIcon>
            <TraceTitle>Running</TraceTitle>
            <TraceTarget code>{test}</TraceTarget>
            <TraceMeta>step 4, 12s</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran</ToolTitle>
                <ToolTarget code>{install}</ToolTarget>
              </ToolHeader>
            </Tool>
            <Tool state="output-error">
              <ToolHeader>
                <ToolTitle>Failed to run</ToolTitle>
                <ToolTarget code>{lint}</ToolTarget>
              </ToolHeader>
            </Tool>
            <Tool>
              <ToolHeader>
                <ToolTitle>Ran</ToolTitle>
                <ToolTarget code>{build}</ToolTarget>
              </ToolHeader>
            </Tool>
            <Tool state="input-available">
              <ToolHeader>
                <ToolTitle>Running</ToolTitle>
                <ToolTarget code>{test}</ToolTarget>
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
