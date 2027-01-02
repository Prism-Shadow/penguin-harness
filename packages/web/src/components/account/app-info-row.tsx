/**
 * The account-menu App info row — one row for every session, opening the App info dialog. Its
 * label never changes and the running version sits muted on the right. Where the software update
 * stands is not said here: the update button beside the account is the one place that prompts
 * for it. A Menu row, like the menu's other entries.
 */
import { MenuItem } from "@prismshadow/penguin-ui";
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
    <MenuItem
      label={S.appInfo.menuEntry}
      trailing={currentVersion !== null ? `v${currentVersion}` : undefined}
      onSelect={onOpen}
    />
  );
}
