import { Diff, DiffContent, DiffHeader, DiffStat, DiffTitle } from "@prismshadow/penguin-kit"

const before = `.session-row {
  height: 36px;
  padding: 0 12px;
  color: var(--muted-foreground);
}
`

const after = `.session-row {
  min-height: 36px;
  padding: 4px 12px;
  color: var(--foreground);
}
`

export function DiffSplit() {
  return (
    <Diff before={before} after={after} language="css" className="w-full max-w-2xl">
      <DiffHeader>
        <DiffTitle>session-list.css</DiffTitle>
        <DiffStat />
      </DiffHeader>
      <DiffContent view="split" />
    </Diff>
  )
}
