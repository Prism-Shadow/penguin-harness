import { CopyButton, toast } from "@prismshadow/penguin-kit"

import { sessionCost, sessions, usd } from "../blocks/demo-data"

const session = sessions.fixFlaky

export default function CopyButtonComputed() {
  return (
    <CopyButton
      variant="outline"
      value={() => `Tokens ${(session.tokensK ?? 0) * 1000} · Cost ${usd(sessionCost(session))}`}
      onCopyError={() => toast.error("The browser refused to copy. Select the text and copy it by hand.")}
    >
      Copy usage
    </CopyButton>
  )
}
