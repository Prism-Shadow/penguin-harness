import { FilePenIcon, SearchIcon, TerminalIcon } from "lucide-react"

import {
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The settings page, as the Field migration edits it; its test run (testRun) and FieldError search (migrateRun).
const settings = sessions.migrate.files![1]
// The line names the file by its folder and name, so the name is not cut; the full path is its title.
const shortPath = settings.path.split("/").slice(-2).join("/")

export function TraceDescriptionDemo() {
  return (
    <Trace className="max-w-sm">
      <TraceLine>
        <TraceIcon>
          <FilePenIcon />
        </TraceIcon>
        <TraceTitle title={settings.path}>Edited <code className="font-mono">{shortPath}</code></TraceTitle>
        <TraceDescription className="font-mono">
          +{settings.added} −{settings.removed}
        </TraceDescription>
      </TraceLine>
      <TraceLine>
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Ran <code className="font-mono">pnpm test</code></TraceTitle>
        <TraceDescription>14s</TraceDescription>
      </TraceLine>
      <TraceLine>
        <TraceIcon>
          <SearchIcon />
        </TraceIcon>
        <TraceTitle>Searched for <code className="font-mono">FieldError</code></TraceTitle>
        <TraceDescription>8 results</TraceDescription>
      </TraceLine>
    </Trace>
  )
}
