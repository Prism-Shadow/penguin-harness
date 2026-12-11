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

import { tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run: what it read, the test that failed, the files it changed.
const { reads, files } = tokenRefresh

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
              <TraceTitle>{`Read ${reads.length} files`}</TraceTitle>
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
              Ran <code className="font-mono">{tokenRefresh.testCommand}</code>
            </ToolTitle>
            <ToolDescription>1 failed</ToolDescription>
          </ToolHeader>
          <ToolContent>
            <ToolOutput output={tokenRefresh.failure} />
          </ToolContent>
        </Tool>
      </Trace>
      {/* A card only for a result the person acts on. */}
      <Changes>
        <ChangesHeader>
          <FileDiffIcon />
          <ChangesTitle>{`${files.length} files changed`}</ChangesTitle>
          <ChangesAction>
            <Button variant="ghost" size="xs">
              Review
            </Button>
          </ChangesAction>
        </ChangesHeader>
        <ChangesList>
          {files.map((f) => (
            <ChangesItem key={f.path}>
              <ChangesItemIcon>
                <FilePenIcon />
              </ChangesItemIcon>
              <ChangesPath path={f.path} />
              <ChangesStat additions={f.added} deletions={f.removed} />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
    </div>
  )
}
