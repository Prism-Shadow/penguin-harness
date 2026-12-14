import { TerminalIcon } from "lucide-react"

import {
  CodeBlock,
  CodeBlockContent,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

export function ToolBasic() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <TerminalIcon />
            </TraceIcon>
            <TraceTitle>Ran</TraceTitle>
            <TraceTarget code>git status --short</TraceTarget>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>
              {` M packages/kit/src/components/field.tsx
 M packages/web/src/settings/page.tsx
?? packages/kit/test/field.test.tsx`}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
