/**
 * Account page of the Settings dialog: the credentials the signed-in account can change. Only
 * mounted where a password exists to change — the desktop shell's own window signs in with a
 * session the shell minted itself and is filtered out by the section registry (see
 * offersChangePassword for the full rule).
 *
 * One settings row, shaped like every other: what it is about on the start side ("Password"),
 * the button that opens the change-password dialog on the end side.
 */
import { useState } from "react";
import { Button, FieldGroup } from "@prismshadow/penguin-kit";
import { S, ChangePasswordDialog } from "@prismshadow/penguin-web/internal";
import { SettingRow, SettingsSection } from "./settings-kit";

export function AccountSection() {
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  return (
    <SettingsSection>
      <FieldGroup>
        <SettingRow inline label={S.account.password}>
          <Button size="sm" variant="outline" onClick={() => setChangePasswordOpen(true)}>
            {S.account.changePassword}
          </Button>
        </SettingRow>
      </FieldGroup>
      <ChangePasswordDialog
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </SettingsSection>
  );
}
