import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationDescription,
  ConfirmationTitle,
} from "@prismshadow/penguin-kit"

export function PatternApprovalSummary() {
  return (
    <Confirmation className="w-full max-w-md">
      <ConfirmationTitle>Allow the agent to continue?</ConfirmationTitle>
      <ConfirmationDescription>It wants to clean up the build and reinstall dependencies.</ConfirmationDescription>
      <ConfirmationActions>
        <ConfirmationAction decision="deny">Deny</ConfirmationAction>
        <ConfirmationAction decision="allow">Allow once</ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
