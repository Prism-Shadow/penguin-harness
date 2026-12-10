import {
  Confirmation,
  ConfirmationAccepted,
  ConfirmationRejected,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const push = sessions.fixFlaky.waitingFor?.command

export function ConfirmationOutcomes() {
  return (
    <div className="flex flex-col gap-3">
      <Confirmation state="output-available" approval={{ approved: true }}>
        <ConfirmationAccepted>
          You allowed <code>{push}</code>
        </ConfirmationAccepted>
        <ConfirmationRejected>
          You denied <code>{push}</code>
        </ConfirmationRejected>
      </Confirmation>
      <Confirmation state="output-denied" approval={{ approved: false }}>
        <ConfirmationAccepted>
          You allowed <code>rm -rf node_modules</code>
        </ConfirmationAccepted>
        <ConfirmationRejected>
          You denied <code>rm -rf node_modules</code>
        </ConfirmationRejected>
      </Confirmation>
    </div>
  )
}
