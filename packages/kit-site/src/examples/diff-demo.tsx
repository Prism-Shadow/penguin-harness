import { Diff, DiffContent, DiffHeader, DiffStat, DiffTitle } from "@prismshadow/penguin-kit"

const before = `export const approvals = {
  deploy: "allow",
  run_command: "ask",
  read_file: "allow",
}

export function canRun(tool: string) {
  return approvals[tool] === "allow"
}
`

const after = `export const approvals = {
  deploy: "ask",
  run_command: "ask",
  read_file: "allow",
  write_file: "ask",
}

export function canRun(tool: keyof typeof approvals) {
  return approvals[tool] === "allow"
}
`

export function DiffDemo() {
  return (
    <Diff before={before} after={after} language="ts" className="w-full max-w-2xl">
      <DiffHeader>
        <DiffTitle>src/approvals.ts</DiffTitle>
        <DiffStat />
      </DiffHeader>
      <DiffContent />
    </Diff>
  )
}
