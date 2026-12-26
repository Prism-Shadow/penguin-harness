import { CircleXIcon } from "lucide-react"

import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The crash in the session list the flaky-e2e session hit (sessionListCrash): a row renders before its session loads.
const listFile = sessions.fixFlaky.files![0].path

const STACK = `TypeError: Cannot read properties of undefined (reading 'title')
    at SessionRow (${listFile}:42:31)
    at SessionList (${listFile}:18:12)
    at renderWithHooks (node_modules/react-dom/cjs/react-dom.development.js:14985:18)
    at beginWork (node_modules/react-dom/cjs/react-dom.development.js:19049:16)
    at performUnitOfWork (node_modules/react-dom/cjs/react-dom.development.js:22776:12)
    at workLoopSync (node_modules/react-dom/cjs/react-dom.development.js:22707:5)`

const [error, ...frames] = STACK.split("\n").map((line) => line.trim())

export function StackTraceBasic() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="error">
            <TraceIcon>
              <CircleXIcon />
            </TraceIcon>
            <TraceTitle>Failed: {error}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            <CodeBlockContent>
              <CodeBlockLine className="font-medium text-destructive">{error}</CodeBlockLine>
              {frames.map((frame, index) => (
                <CodeBlockLine
                  key={index}
                  className={frame.includes("node_modules") ? "text-muted-foreground" : undefined}
                >
                  {"    "}
                  {frame}
                </CodeBlockLine>
              ))}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
