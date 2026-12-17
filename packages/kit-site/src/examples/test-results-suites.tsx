import {
  CheckIcon,
  CircleDashedIcon,
  FileCodeIcon,
  FlaskConicalIcon,
  XIcon,
} from "lucide-react"

import {
  CodeBlock,
  CodeBlockContent,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

type Test = {
  name: string
  status: "passed" | "failed" | "skipped"
  error?: string
}

// The test files the two sessions changed: the Field migration's, and the flaky e2e's.
const fieldTest = sessions.migrate.files![2].path
const listSpec = sessions.fixFlaky.files![1].path

const suites: { path: string; tests: Test[] }[] = [
  {
    path: fieldTest,
    tests: [
      { name: "links the label to its control", status: "passed" },
      { name: "shows the error under the control", status: "passed" },
      { name: "marks a required field", status: "skipped" },
    ],
  },
  {
    path: listSpec,
    tests: [
      { name: "lists sessions newest first", status: "passed" },
      {
        name: "keeps the selection after a refresh",
        status: "failed",
        error: `Exceeded timeout of 5000 ms for a test.

  at Object.<anonymous> (${listSpec}:45:12)`,
      },
      { name: "groups sessions by day", status: "passed" },
    ],
  },
]

function countTests(tests: Test[]) {
  return {
    total: tests.length,
    failed: tests.filter((test) => test.status === "failed").length,
    skipped: tests.filter((test) => test.status === "skipped").length,
  }
}

/** "8 tests, 2 failed, 1 skipped": the row's trailing meta. */
function formatCounts({ total, failed, skipped }: ReturnType<typeof countTests>) {
  // Each part carries its own comma, so the Chinese can carry 「，」.
  return (
    `${total} tests` +
    (failed > 0 ? `, ${failed} failed` : "") +
    (skipped > 0 ? `, ${skipped} skipped` : "")
  )
}

function TestRow({ test }: { test: Test }) {
  if (test.status === "failed") {
    return (
      <TraceCollapsible>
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
            <CodeBlockContent wrap>
              {test.error}
            </CodeBlockContent>
          </CodeBlock>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    )
  }

  return (
    <TraceLine>
      <TraceIcon>
        {test.status === "skipped" ? <CircleDashedIcon /> : <CheckIcon />}
      </TraceIcon>
      <TraceTitle>
        {test.status === "skipped" ? `Skipped ${test.name}` : test.name}
      </TraceTitle>
    </TraceLine>
  )
}

export function TestResultsSuites() {
  const summary = countTests(suites.flatMap((suite) => suite.tests))

  return (
    <Trace className="max-w-md">
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine status={summary.failed > 0 ? "error" : undefined}>
            <TraceIcon>
              <FlaskConicalIcon />
            </TraceIcon>
            <TraceTitle>Ran the tests</TraceTitle>
            {/* The run's line says what failed; a skip is told on its suite's line. */}
            <TraceMeta>{formatCounts({ ...summary, skipped: 0 })}</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            {suites.map((suite) => {
              const counts = countTests(suite.tests)

              return (
                <TraceCollapsible
                  key={suite.path}
                  defaultOpen={counts.failed > 0}
                >
                  <TraceCollapsibleTrigger>
                    <TraceLine status={counts.failed > 0 ? "error" : undefined}>
                      <TraceIcon>
                        <FileCodeIcon />
                      </TraceIcon>
                      <TraceTarget code>{suite.path}</TraceTarget>
                      <TraceMeta>{formatCounts(counts)}</TraceMeta>
                    </TraceLine>
                  </TraceCollapsibleTrigger>
                  <TraceCollapsibleContent keepMounted>
                    <Trace>
                      {suite.tests.map((test) => (
                        <TestRow key={test.name} test={test} />
                      ))}
                    </Trace>
                  </TraceCollapsibleContent>
                </TraceCollapsible>
              )
            })}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
