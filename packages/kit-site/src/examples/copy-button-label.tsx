import { CopyButton } from "@prismshadow/penguin-kit"

import { sessions, shareUrl } from "../blocks/demo-data"

export default function CopyButtonLabel() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CopyButton value={shareUrl(sessions.fixFlaky)} variant="outline">
        Copy link
      </CopyButton>
      <CopyButton value={sessions.fixFlaky.id} variant="secondary" size="xs">
        Copy ID
      </CopyButton>
    </div>
  )
}
