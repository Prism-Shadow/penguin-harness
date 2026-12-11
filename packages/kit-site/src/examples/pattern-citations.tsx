"use client"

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

// Each marker sits right after its claim and opens its source; the list under the answer holds
// every source once, numbered as in the text. Code is cited by file and line.
export function PatternCitations() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <p className="text-sm leading-6">
        A session expires after 15 minutes
        <Citation index={1}>
          <CitationTrigger />
          <CitationContent>
            <CitationSource>src/auth/token.ts:12</CitationSource>
            <CitationTitle>
              <code className="font-mono">export const TOKEN_TTL = 15 * 60</code>
            </CitationTitle>
          </CitationContent>
        </Citation>
        {", but the docs still say an hour"}
        <Citation index={2} href="https://penguin.ooo/docs/sessions">
          <CitationTrigger />
          <CitationContent>
            <CitationSource />
            <CitationTitle>Session lifetime</CitationTitle>
          </CitationContent>
        </Citation>
        {"."}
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
            <li className="flex items-center gap-2">
              <span className="text-muted-foreground tabular-nums">1</span>
              <FileTextIcon aria-hidden="true" className="text-muted-foreground size-4" />
              <code className="font-mono">src/auth/token.ts:12</code>
            </li>
            <li className="flex items-center gap-2">
              <span className="text-muted-foreground tabular-nums">2</span>
              <GlobeIcon aria-hidden="true" className="text-muted-foreground size-4" />
              <a href="https://penguin.ooo/docs/sessions" className="underline-offset-4 hover:underline">
                Session lifetime
              </a>
              <span className="text-muted-foreground">penguin.ooo</span>
            </li>
          </ol>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  )
}
