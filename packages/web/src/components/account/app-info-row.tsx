/**
 * The account-menu App info row — one row for every session, opening the App info dialog. Its
 * label never changes and the running version sits muted on the right. Where the software update
 * stands is not said here: the update button beside the account is the one place that prompts
 * for it. A kit menu item, like the menu's other entries.
 */
import { DropdownMenuItem, DropdownMenuShortcut } from "@prismshadow/penguin-kit";
import { InfoIcon } from "lucide-react";
import { S } from "../../lib/strings";

import { useUpdateFlow } from "../../lib/use-update-flow";

export function AppInfoRow({
  onOpen,
}: {
  /** Click: the account menu closes and the App info dialog opens. */
  onOpen: () => void;
}) {
  const { currentVersion } = useUpdateFlow();
  return (
    <DropdownMenuItem onClick={onOpen}>
      <InfoIcon />
      <span className="min-w-0 flex-1">{S.appInfo.menuEntry}</span>
      {currentVersion !== null && (
        <DropdownMenuShortcut>{`v${currentVersion}`}</DropdownMenuShortcut>
      )}
    </DropdownMenuItem>
  );
}
