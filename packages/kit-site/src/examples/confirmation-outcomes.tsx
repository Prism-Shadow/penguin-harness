import {
  Confirmation,
  ConfirmationAccepted,
  ConfirmationRejected,
} from "@prismshadow/penguin-kit"

export function ConfirmationOutcomes() {
  return (
    <div className="flex flex-col gap-3">
      <Confirmation state="output-available" approval={{ approved: true }}>
        <ConfirmationAccepted>
          You allowed <code>git push origin main</code>
        </ConfirmationAccepted>
        <ConfirmationRejected>
          You denied <code>git push origin main</code>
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
