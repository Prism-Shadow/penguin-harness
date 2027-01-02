/**
 * Settings › General's "Check for updates automatically": the desktop app's own switch, so it is
 * there only in the shell's own window, and only while the shell says it has one (an install that
 * cannot update itself, or a shell from before the switch, sends none). It belongs to the app on
 * this machine, not to the account. PENGUIN_UPDATE_CHECK=off holds it off, and the row says so.
 */
import { ToggleRow } from "@prismshadow/penguin-ui";
import {
  S,
  isDesktopShellWindow,
  requestClientAutoCheck,
  useAuth,
  useDesktopUpdate,
  useInstantSetting,
} from "@prismshadow/penguin-web/internal";

export function UpdateCheckRow() {
  const { sessionVia } = useAuth();
  const shell = isDesktopShellWindow({ sessionVia });
  const autoCheck = useDesktopUpdate(shell, true).status?.autoCheck;
  const setting = useInstantSetting(autoCheck === "on", requestClientAutoCheck);
  if (!shell || autoCheck === undefined) return null;
  const held = autoCheck === "off-by-env";
  return (
    <ToggleRow
      label={S.settings.autoUpdateCheck}
      status={held ? S.settings.autoUpdateCheckHeld : undefined}
      info={S.settings.autoUpdateCheckInfo}
      checked={setting.value}
      onChange={(next) => void setting.set(next)}
      disabled={held || setting.busy}
    />
  );
}
