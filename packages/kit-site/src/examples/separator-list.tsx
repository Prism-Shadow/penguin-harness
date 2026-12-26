import { Separator } from "@prismshadow/penguin-kit"

import { sessionModels, workspacePath } from "../blocks/demo-data"

// A new session in penguin-harness: the default model, the default thinking level (demo-data's
// defaultThinkingLevel) and the workspace it runs in.

export function SeparatorList() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-2 text-sm">
      <dl className="flex items-center justify-between">
        <dt>Model</dt>
        <dd className="text-muted-foreground">{sessionModels[0].name}</dd>
      </dl>
      <Separator />
      <dl className="flex items-center justify-between">
        <dt>Thinking level</dt>
        <dd className="text-muted-foreground">High</dd>
      </dl>
      <Separator />
      <dl className="flex items-center justify-between gap-4">
        <dt className="shrink-0">Workspace</dt>
        <dd className="text-muted-foreground min-w-0 font-mono wrap-anywhere">{workspacePath}</dd>
      </dl>
    </div>
  )
}
