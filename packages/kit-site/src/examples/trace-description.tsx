import { FilePenIcon, SearchIcon, TerminalIcon } from "lucide-react"

import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The settings page, as the Field migration edits it; its test run (testRun) and FieldError search (migrateRun).
const settings = sessions.migrate.files![1]
// The line names the file by its folder and name, so the name is not cut; the full path is its title.

export function TraceDescriptionDemo() {
  return (
    <Trace className="max-w-sm">
      <TraceLine>
        <TraceIcon>
          <FilePenIcon />
        </TraceIcon>
        <TraceTitle>Edited</TraceTitle>
        <TraceTarget code>{settings.path}</TraceTarget>
        <TraceMeta>
          +{settings.added} −{settings.removed}
        </TraceMeta>
      </TraceLine>
      <TraceLine>
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Ran</TraceTitle>
        <TraceTarget code>pnpm test</TraceTarget>
        <TraceMeta>14s</TraceMeta>
      </TraceLine>
      <TraceLine>
        <TraceIcon>
          <SearchIcon />
        </TraceIcon>
        <TraceTitle>Searched for</TraceTitle>
        <TraceTarget code>FieldError</TraceTarget>
        <TraceMeta>8 results</TraceMeta>
      </TraceLine>
    </Trace>
  )
}
