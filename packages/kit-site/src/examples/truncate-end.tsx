import { Truncate } from "@prismshadow/penguin-kit"

import { windowsInstallerSessionId } from "../blocks/demo-data"

export function TruncateEnd() {
  return (
    <div className="flex w-full max-w-56 flex-col gap-1.5 text-sm">
      <Truncate>Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18</Truncate>
      <Truncate position="middle" tail={6} className="text-muted-foreground font-mono text-xs">
        {windowsInstallerSessionId}
      </Truncate>
    </div>
  )
}
