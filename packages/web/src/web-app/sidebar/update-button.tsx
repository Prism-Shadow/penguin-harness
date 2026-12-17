/**
 * The update button beside the account, as the pinned sidebar and the collapsed rail draw it:
 * shown only while the update has something to do or something moving (lib/update-flow.ts's
 * `updateButtonModel`), and opening the update dialog in every state. Passive: the update flow's
 * owner (the App info dialog, mounted by the app layout) drives the polling.
 *
 * Kit parts: the pinned sidebar's is a small outline `Button` at the account row's end, its
 * short text on it and the full sentence (with the version) as its accessible name; the rail's
 * is a `SidebarMenuButton` above the avatar, an icon whose tooltip and name are that sentence.
 * While something moves (a download, the restart) a `Spinner` leads.
 */
import { Button, SidebarMenuButton, SidebarMenuItem, Spinner } from "@prismshadow/penguin-kit";
import { DownloadIcon } from "kubai-icons-react/line";
import { updateButtonModel } from "../../lib/update-flow";
import { updateButtonCopy } from "../../lib/update-button-copy";
import { openUpdateDialog, useUpdateFlow } from "../../lib/use-update-flow";
import { ControlIcon } from "./nav-icon";

/** The pinned sidebar's button. `beforeOpen` lets the account row close its own menu first. */
export function SidebarUpdate({ beforeOpen }: { beforeOpen?: () => void }) {
  const { flow } = useUpdateFlow();
  const model = updateButtonModel(flow);
  if (model === null) return null;
  const copy = updateButtonCopy(model);
  return (
    <Button
      variant="outline"
      size="xs"
      data-slot="update-button"
      aria-label={copy.sentence}
      className="max-w-[60%] shrink-0"
      onClick={() => {
        beforeOpen?.();
        openUpdateDialog();
      }}
    >
      {copy.busy && <Spinner aria-hidden />}
      <span className="min-w-0 truncate">{copy.text}</span>
    </Button>
  );
}

/** The collapsed rail's square, above the avatar: its own menu item, so nothing is left behind when hidden. */
export function RailUpdate({ className }: { className?: string }) {
  const { flow } = useUpdateFlow();
  const model = updateButtonModel(flow);
  if (model === null) return null;
  const copy = updateButtonCopy(model);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        data-slot="update-button"
        aria-label={copy.sentence}
        tooltip={copy.sentence}
        className={className}
        onClick={openUpdateDialog}
      >
        {copy.busy ? <Spinner aria-hidden /> : <ControlIcon icon={DownloadIcon} />}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
