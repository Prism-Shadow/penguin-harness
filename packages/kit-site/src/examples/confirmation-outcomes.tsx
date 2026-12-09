import {
  Confirmation,
  ConfirmationAccepted,
  ConfirmationRejected,
} from "@prismshadow/penguin-kit"

export function ConfirmationOutcomes() {
  return (
    <div className="flex flex-col gap-3">
      <Confirmation state="output-available" approval={{ approved: true }}>
        <ConfirmationAccepted>You allowed git push origin main</ConfirmationAccepted>
        <ConfirmationRejected>You denied git push origin main</ConfirmationRejected>
      </Confirmation>
      <Confirmation state="output-denied" approval={{ approved: false }}>
        <ConfirmationAccepted>You allowed rm -rf node_modules</ConfirmationAccepted>
        <ConfirmationRejected>You denied rm -rf node_modules</ConfirmationRejected>
      </Confirmation>
    </div>
  )
}
