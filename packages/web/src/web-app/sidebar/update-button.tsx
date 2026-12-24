/**
 * The update button above the account's row: shown only while the update has something to do or
 * something moving (lib/update-flow.ts's `updateButtonModel`), and opening the update dialog in
 * every state. Passive: the update flow's owner (the App info dialog, mounted by the app layout)
 * drives the polling.
 *
 * It is a sidebar row like the account's, outlined: an icon on the icon column (a `Spinner` while
 * something moves: a download, the restart), its short text, and the full sentence (with the
 * version) as its accessible name and, folded, its hint.
 */
import { SidebarMenuButton, Spinner } from "@prismshadow/penguin-kit";
import { DownloadIcon } from "kubai-icons-react/line";
import { updateButtonModel } from "../../lib/update-flow";
import { updateButtonCopy } from "../../lib/update-button-copy";
import { openUpdateDialog, useUpdateFlow } from "../../lib/use-update-flow";
import { SIDEBAR_ROW, RowFill } from "./fold-row";
import { ControlIcon } from "./nav-icon";

export function SidebarUpdate() {
  const { flow } = useUpdateFlow();
  const model = updateButtonModel(flow);
  if (model === null) return null;
  const copy = updateButtonCopy(model);
  return (
    <SidebarMenuButton
      variant="outline"
      size="compact"
      data-slot="update-button"
      aria-label={copy.sentence}
      tooltip={copy.sentence}
      className={SIDEBAR_ROW}
      onClick={openUpdateDialog}
    >
      <RowFill icon={copy.busy ? <Spinner aria-hidden /> : <ControlIcon icon={DownloadIcon} />}>
        <span className="min-w-0 truncate">{copy.text}</span>
      </RowFill>
    </SidebarMenuButton>
  );
}
