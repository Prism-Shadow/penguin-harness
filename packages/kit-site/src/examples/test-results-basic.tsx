import { CheckIcon, FlaskConicalIcon, XIcon } from "lucide-react"

import { CodeBlock, CodeBlockContent } from "@prismshadow/penguin-kit"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The Field migration's tests, on a run before the error was linked to its control.
const fieldTest = sessions.migrate.files![2].path

const tests: { name: string; error?: string }[] = [
  { name: "links the label to its control" },
  {
    name: "shows the error under the control",
    error: `expect(element).toHaveAttribute("aria-describedby")

Expected the element to have attribute:
  aria-describedby
Received:
  null

  at Object.<anonymous> (${fieldTest}:31:18)`,
  },
  { name: "marks a required field" },
]

const failed = tests.filter((test) => test.error).length

export function TestResultsBasic() {
  return (
    <Trace className="max-w-sm">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status="error">
            <TraceIcon>
              <FlaskConicalIcon />
            </TraceIcon>
            <TraceTitle>{`Ran ${tests.length} tests, ${failed} failed`}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {tests.map((test) =>
              test.error ? (
                <TraceCollapsible key={test.name} defaultOpen>
                  <TraceCollapsibleTrigger>
                    <TraceLine status="error">
                      <TraceIcon>
                        <XIcon />
                      </TraceIcon>
                      <TraceTitle>{test.name}</TraceTitle>
                    </TraceLine>
                  </TraceCollapsibleTrigger>
                  <TraceCollapsibleContent>
                    <CodeBlock size="sm">
                      <CodeBlockContent wrap className="max-h-64">
                        {test.error}
                      </CodeBlockContent>
                    </CodeBlock>
                  </TraceCollapsibleContent>
                </TraceCollapsible>
              ) : (
                <TraceLine key={test.name}>
                  <TraceIcon>
                    <CheckIcon />
                  </TraceIcon>
                  <TraceTitle>{test.name}</TraceTitle>
                </TraceLine>
              )
            )}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
