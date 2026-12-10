"use client"

import { FileDiffIcon, FilePenIcon, FileTextIcon } from "lucide-react"

import {
  Button,
  Changes,
  ChangesAction,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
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
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

const reads = ["src/auth/session.ts", "src/auth/token.ts", "src/auth/refresh.ts"]

export function PatternToolResults() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <Trace>
        {/* A run of reads folds into one line. */}
        <TraceCollapsible>
          <TraceCollapsibleTrigger>
            <TraceLine>
              <TraceIcon>
                <FileTextIcon />
              </TraceIcon>
              <TraceTitle>Read 3 files</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            <Trace>
              {reads.map((path) => (
                <TraceLine key={path}>
                  <TraceTitle>
                    <code className="font-mono">{path}</code>
                  </TraceTitle>
                </TraceLine>
              ))}
            </Trace>
          </TraceCollapsibleContent>
        </TraceCollapsible>
        {/* A failure stays open, with the output as the tool printed it. */}
        <Tool state="output-error" defaultOpen>
          <ToolHeader>
            <ToolTitle>
              Ran <code className="font-mono">npm test</code>
            </ToolTitle>
            <ToolDescription>1 failed</ToolDescription>
          </ToolHeader>
          <ToolContent>
            <ToolOutput output={"FAIL src/auth/refresh.test.ts\n  ✕ refreshes 30 s before expiry"} />
          </ToolContent>
        </Tool>
      </Trace>
      {/* A card only for a result the person acts on. */}
      <Changes>
        <ChangesHeader>
          <FileDiffIcon />
          <ChangesTitle>3 files changed</ChangesTitle>
          <ChangesAction>
            <Button variant="ghost" size="xs">
              Review
            </Button>
          </ChangesAction>
        </ChangesHeader>
        <ChangesList>
          <ChangesItem>
            <ChangesItemIcon>
              <FilePenIcon />
            </ChangesItemIcon>
            <ChangesPath path="src/auth/refresh.ts" />
            <ChangesStat additions={2} deletions={1} />
          </ChangesItem>
          <ChangesItem>
            <ChangesItemIcon>
              <FilePenIcon />
            </ChangesItemIcon>
            <ChangesPath path="src/api/client.ts" />
            <ChangesStat additions={9} deletions={2} />
          </ChangesItem>
          <ChangesItem>
            <ChangesItemIcon>
              <FilePenIcon />
            </ChangesItemIcon>
            <ChangesPath path="src/auth/refresh.test.ts" />
            <ChangesStat additions={42} deletions={0} />
          </ChangesItem>
        </ChangesList>
      </Changes>
    </div>
  )
}
