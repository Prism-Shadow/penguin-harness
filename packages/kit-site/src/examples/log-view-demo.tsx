import { LogView, LogViewContent, LogViewHeader, LogViewTitle } from "@prismshadow/penguin-kit"

const lines = [
  "$ pnpm --filter @prismshadow/penguin-kit test",
  "",
  " RUN  v4.1.12 /workspace/packages/kit",
  "",
  " \u001b[32m✓\u001b[39m test/badge.test.tsx (3 tests) 18ms",
  " \u001b[32m✓\u001b[39m test/markdown.test.tsx (12 tests) 64ms",
  " \u001b[31m✗\u001b[39m test/diff.test.tsx > joins changed words separated by spaces",
  "   \u001b[2mExpected\u001b[22m [[0, 9]] \u001b[2mReceived\u001b[22m [[0, 3], [4, 9]]",
  "",
  " Test Files  \u001b[31m1 failed\u001b[39m | \u001b[32m2 passed\u001b[39m (3)",
  "      Tests  \u001b[31m1 failed\u001b[39m | \u001b[32m14 passed\u001b[39m (15)",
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
