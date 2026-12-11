/**
 * Account page of the Settings dialog: the credentials the signed-in account can change. Only
 * mounted where a password exists to change — the desktop shell's own window signs in
 * through a one-shot token and is filtered out by the section registry (see
 * offersChangePassword for the full rule).
 *
 * One kit Item: what the action changes on the start side, the button that opens the
 * change-password dialog on the end side.
 */
import { useState } from "react";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit";
import { S, ChangePasswordDialog } from "@prismshadow/penguin-web/internal";
import { SettingsSection } from "./settings-kit";

export function AccountSection() {
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  return (
    <SettingsSection>
      <Item variant="outline">
        <ItemContent>
          <ItemTitle>{S.account.changePassword}</ItemTitle>
          <ItemDescription>{S.settings.changePasswordInfo}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button size="sm" variant="outline" onClick={() => setChangePasswordOpen(true)}>
            {S.account.changePassword}
          </Button>
        </ItemActions>
      </Item>
      <ChangePasswordDialog
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </SettingsSection>
  );
}
