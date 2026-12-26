import type * as React from "react"

import { Button, Icon, IconProvider } from "@prismshadow/penguin-kit"

/** A theme's own drawing of the "plus" mark: a filled square with a cut-out cross. */
function BlockPlusIcon(props: React.ComponentProps<"svg">) {
  return (
    // ui-allow hand-svg: an own drawing, which is what IconProvider takes
    <svg viewBox="0 0 16 16" fill="currentColor" {...props}>
      <path d="M3 1h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm4.25 3.5v2.75H4.5v1.5h2.75v2.75h1.5V8.75h2.75v-1.5H8.75V4.5Z" />
    </svg>
  )
}

export function IconSet() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline">
        <Icon name="plus" />
        New chat
      </Button>
      <IconProvider icons={{ plus: BlockPlusIcon }}>
        <Button variant="outline">
          <Icon name="plus" />
          New chat
        </Button>
      </IconProvider>
    </div>
  )
}
