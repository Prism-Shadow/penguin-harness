import { Separator } from "@prismshadow/penguin-kit"

import { workspacePath } from "../blocks/demo-data"

export function SeparatorList() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-2 text-sm">
      <dl className="flex items-center justify-between">
        <dt>Model</dt>
        <dd className="text-muted-foreground">Claude Opus 5.5</dd>
      </dl>
      <Separator />
      <dl className="flex items-center justify-between">
        <dt>Thinking level</dt>
        <dd className="text-muted-foreground">High</dd>
      </dl>
      <Separator />
      <dl className="flex items-center justify-between gap-4">
        <dt className="shrink-0">Workspace</dt>
        <dd className="text-muted-foreground min-w-0 truncate font-mono">{workspacePath}</dd>
      </dl>
    </div>
  )
}
