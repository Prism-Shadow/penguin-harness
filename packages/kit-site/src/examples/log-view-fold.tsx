import { LogFold } from "@prismshadow/penguin-kit"

import { kitTestRun } from "../blocks/demo-data"

const { passing } = kitTestRun

export default function LogViewFold() {
  return (
    <LogFold
      className="w-full max-w-md"
      defaultOpen
      copyLabel="Copy log"
      aria-label="Test output"
      lines={[`$ ${kitTestRun.command}`, ...passing.map((f) => `✓ ${f.file} (${f.tests} tests) ${f.ms}ms`)]}
    >
      Show log
    </LogFold>
  )
}
