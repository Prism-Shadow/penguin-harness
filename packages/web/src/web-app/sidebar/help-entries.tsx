import { DropdownMenuItem, DropdownMenuShortcut } from "@prismshadow/penguin-kit";
import { InfoIcon, KeyboardIcon, NewspaperIcon } from "kubai-icons-react/line";
import { requestSettings } from "../../lib/settings-request";
import { S } from "../../lib/strings";
import { openAppInfo, useUpdateFlow } from "../../lib/use-update-flow";
import { ControlIcon } from "./nav-icon";

/** The shortcuts, what changed and what is running: in the foot's help menu, or in the account's. */
export function HelpEntries() {
  const { currentVersion } = useUpdateFlow();
  return (
    <>
      <DropdownMenuItem onClick={() => requestSettings({ section: "shortcuts" })}>
        <ControlIcon icon={KeyboardIcon} />
        {S.nav.shortcuts}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => openAppInfo("notes")}>
        <ControlIcon icon={NewspaperIcon} />
        {S.nav.releaseNotes}
      </DropdownMenuItem>
      {/* About: the version, the update flow and the credits (Settings › General). */}
      <DropdownMenuItem onClick={() => openAppInfo()}>
        <ControlIcon icon={InfoIcon} />
        <span className="min-w-0 flex-1">{S.appInfo.menuEntry}</span>
        {currentVersion !== null && (
          <DropdownMenuShortcut>{`v${currentVersion}`}</DropdownMenuShortcut>
        )}
      </DropdownMenuItem>
    </>
  );
}
