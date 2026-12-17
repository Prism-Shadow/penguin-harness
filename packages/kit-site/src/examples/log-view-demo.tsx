import { LogView, LogViewContent, LogViewHeader, LogViewTitle } from "@prismshadow/penguin-kit"

import { kitTestRun } from "../blocks/demo-data"

// The kit's run from demo-data: two test files pass, and one test in the third fails.
const { passing, failing } = kitTestRun
const passed = passing.reduce((sum, f) => sum + f.tests, 0) + failing.tests - 1

const lines = [
  `$ ${kitTestRun.command}`,
  "",
  ` RUN  v${kitTestRun.vitest} /workspace/packages/kit`,
  "",
  ...passing.map((f) => ` \u001b[32m✓\u001b[39m ${f.file} (${f.tests} tests) ${f.ms}ms`),
  ` \u001b[31m✗\u001b[39m ${failing.file} > ${failing.test}`,
  "   \u001b[2mExpected\u001b[22m [[0, 9]] \u001b[2mReceived\u001b[22m [[0, 3], [4, 9]]",
  "",
  ` Test Files  \u001b[31m1 failed\u001b[39m | \u001b[32m${passing.length} passed\u001b[39m (${passing.length + 1})`,
  `      Tests  \u001b[31m1 failed\u001b[39m | \u001b[32m${passed} passed\u001b[39m (${passed + 1})`,
]

export function LogViewDemo() {
  return (
    <LogView className="w-full max-w-2xl">
      <LogViewHeader>
        <LogViewTitle>Terminal</LogViewTitle>
      </LogViewHeader>
      <LogViewContent lines={lines} aria-label="Test output" />
    </LogView>
  )
}
