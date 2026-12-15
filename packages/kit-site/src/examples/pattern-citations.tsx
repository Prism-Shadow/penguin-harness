"use client"

import * as React from "react"
import { FileTextIcon, GlobeIcon } from "lucide-react"

import {
  Citation,
  CitationContent,
  CitationSource,
  CitationTitle,
  CitationTrigger,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

// The answer as the model wrote it, a [n] where each claim cites a source. Code is cited by file
// and line.
const answer = "A session expires after 15 minutes[1], but the docs still say an hour[2]."

/** One source's marker: the numbered chip, which opens the source's card. */
function Marker({ n }: { n: number }) {
  return n === 1 ? (
    <Citation index={1}>
      <CitationTrigger />
      <CitationContent>
        <CitationSource icon={<FileTextIcon />}>src/auth/token.ts:12</CitationSource>
        <CitationTitle>
          <code className="font-mono">export const TOKEN_TTL = 15 * 60</code>
        </CitationTitle>
      </CitationContent>
    </Citation>
  ) : (
    <Citation index={2} href="https://penguin.ooo/docs/sessions">
      <CitationTrigger />
      <CitationContent>
        <CitationSource />
        <CitationTitle>Session lifetime</CitationTitle>
      </CitationContent>
    </Citation>
  )
}

// Each marker sits right after its claim and before the punctuation; the list under the answer
// holds every source once, numbered as in the text, with the same chip.
export function PatternCitations() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <p className="text-sm leading-6 text-pretty">
        {answer.split(/\[(\d+)\]/).map((part, i) =>
          i % 2 ? <Marker key={i} n={Number(part)} /> : <React.Fragment key={i}>{part}</React.Fragment>
        )}
      </p>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <GlobeIcon />
            </TraceIcon>
            <TraceTitle>2 sources</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ol className="flex flex-col gap-2 text-sm">
            <li className="flex min-w-0 items-center gap-2">
              <Marker n={1} />
              <FileTextIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
              <code className="bg-muted min-w-0 rounded-sm px-[0.3em] py-[0.15em] font-mono text-[13px] break-all">src/auth/token.ts:12</code>
            </li>
            <li className="flex min-w-0 items-center gap-2">
              <Marker n={2} />
              <GlobeIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
              <span className="min-w-0">
                <a href="https://penguin.ooo/docs/sessions" className="underline-offset-4 hover:underline">
                  Session lifetime
                </a>
                <span className="text-muted-foreground"> · penguin.ooo</span>
              </span>
            </li>
          </ol>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  )
}
