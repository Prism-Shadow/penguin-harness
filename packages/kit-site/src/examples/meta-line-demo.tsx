import { CheckCircle2Icon, PuzzleIcon } from "lucide-react"

import { MetaLine, MetaLineItem } from "@prismshadow/penguin-kit"

import { plugins } from "../blocks/demo-data"

export function MetaLineDemo() {
  return (
    // A plugin row in a narrow card: the last item gives way first, with an ellipsis.
    <div className="bg-card flex w-full max-w-sm items-center gap-3 rounded-xl border p-3">
      <div className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-lg">
        <PuzzleIcon className="text-muted-foreground size-5" />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="text-sm font-medium">Charts</div>
        <MetaLine>
          <MetaLineItem>{`v${plugins.charts.version}`}</MetaLineItem>
          <MetaLineItem>
            <CheckCircle2Icon className="text-success" />
            Installed
          </MetaLineItem>
          <MetaLineItem>Used by Coder, Reviewer and Planner in every Project</MetaLineItem>
        </MetaLine>
      </div>
    </div>
  )
}
