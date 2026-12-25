import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  ConfirmationWarning,
  Diff,
  DiffContent,
} from "@prismshadow/penguin-kit"

export function ConfirmationWarningExample() {
  return (
    <Confirmation state="approval-requested" className="max-w-lg">
      <ConfirmationTitle>
        Edit <code>release-plan.md</code>?
      </ConfirmationTitle>
      <ConfirmationWarning>This path is outside the workspace</ConfirmationWarning>
      <ConfirmationRequest>
        <Diff
          before="- Release on Thursday"
          after="- Release on Thursday morning"
          exact
          context={Infinity}
        >
          <DiffContent wrap />
        </Diff>
      </ConfirmationRequest>
      <ConfirmationActions>
        <ConfirmationAction decision="deny" shortcut={["⌃", "⌘", "N"]}>
          Deny
        </ConfirmationAction>
        <ConfirmationAction decision="allow" shortcut={["⌃", "⌘", "Y"]}>
          Allow once
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  )
}
