"use client"

import { FileDiffIcon, FilePenIcon } from "lucide-react"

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
  ElapsedTime,
  Tool,
  ToolContent,
  ToolHeader,
  ToolMeta,
  ToolOutput,
  ToolTarget,
  ToolTitle,
  Trace,
  TraceLine,
  TraceTarget,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../blocks/demo-data"

// demo-data's token-refresh run: what it read, the test that failed, the files it changed.
const { reads, files } = tokenRefresh

export function PatternToolResults() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <Trace>
        {/* A run of reads folds into one line, with how long the reads took. */}
        <Tool state="output-available">
          <ToolHeader>
            <ToolTitle>{`Read ${reads.length} files`}</ToolTitle>
            <ToolMeta>
              <ElapsedTime offset={520} running={false} />
            </ToolMeta>
          </ToolHeader>
          <ToolContent>
            <Trace>
              {reads.map((path) => (
                <TraceLine key={path}>
                  <TraceTarget code>{path}</TraceTarget>
                </TraceLine>
              ))}
            </Trace>
          </ToolContent>
        </Tool>
        {/* A failure stays open, with the output as the tool printed it under the Failed label. */}
        <Tool state="output-error" defaultOpen>
          <ToolHeader>
            <ToolTitle className="max-sm:sr-only">Ran</ToolTitle>
            <ToolTarget code>{tokenRefresh.testCommand}</ToolTarget>
            <ToolMeta>1 failed</ToolMeta>
          </ToolHeader>
          <ToolContent>
            <ToolOutput errorText={tokenRefresh.failure} />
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
