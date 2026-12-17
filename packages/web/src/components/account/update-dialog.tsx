/**
 * The update dialog behind the update button beside the account: a narrow dialog whose title is
 * where the update stands, one sentence, and at most one button — the step the user can take.
 *
 * - A release on offer: what fetching it does, its release notes link, and "Download and update";
 *   nothing is fetched before that press, and the dialog then follows the download.
 * - Downloading: the progress bar (a server job that reports only stages shows an indeterminate
 *   bar and names the stage); no button.
 * - Ready: what the restart does — it interrupts running tasks — and the restart step: "Install and
 *   restart" in the desktop window, "Restart and update" on a server. It runs the same path as the
 *   App info dialog's button, so the desktop window still goes through the shell's pre-install
 *   sweep (a window with unsaved edits can call the update off). A server nothing supervises has
 *   no button: the sentence says to restart it in a terminal.
 * - Restarting: the spinner and what happens next.
 *
 * It shows only the states the button does. When the flow leaves them — the install failed its
 * final check, a download failed — the dialog closes itself, and the outcome toasts as it does
 * whenever the App info dialog is closed. Closing never cancels anything. Mounted once by the app
 * layout, beside the App info dialog.
 */
import { useEffect, type ReactNode } from "react";

import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Link,
  Progress,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";
import {
  updateButtonModel,
  type UpdateButtonModel,
  type UpdateFlow,
  type UpdateMode,
} from "../../lib/update-flow";
import {
  closeUpdateDialog,
  downloadUpdate,
  installUpdate,
  useUpdateFlow,
} from "../../lib/use-update-flow";

export function UpdateDialog() {
  const { mode, flow, updateDialogOpen } = useUpdateFlow();
  const model = updateButtonModel(flow);
  const gone = model === null;
  useEffect(() => {
    if (updateDialogOpen && gone) closeUpdateDialog();
  }, [updateDialogOpen, gone]);
  if (model === null) return null;
  const step = nextStep(mode, flow);
  return (
    <Dialog
      open={updateDialogOpen}
      onOpenChange={(open) => {
        if (!open) closeUpdateDialog();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{titleOf(model)}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm">
          <UpdateDialogBody mode={mode} flow={flow} />
        </div>
        {step !== null && <DialogFooter>{step}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's title: where the update stands, with the version. */
export function titleOf(model: UpdateButtonModel): string {
  switch (model.kind) {
    case "available":
      return S.update.newVersion(model.version);
    case "downloading":
      return S.update.downloading(model.version);
    case "ready":
      return S.update.readyTitle(model.version);
    case "restarting":
      return S.update.restarting;
  }
}

/** The sentence (and the progress) under the title. Stateless, for a static-markup test. */
export function UpdateDialogBody({
  mode,
  flow,
}: {
  mode: UpdateMode;
  flow: UpdateFlow;
}): ReactNode {
  switch (flow.kind) {
    case "available":
      return (
        <>
          <p className="text-muted-foreground">
            {mode === "client" ? S.update.availableBodyClient : S.update.availableBodyRelease}
          </p>
          {flow.releaseUrl !== null && (
            <p>
              <Link href={flow.releaseUrl} external variant="standalone">
                {S.update.releaseNotes}
              </Link>
            </p>
          )}
        </>
      );
    case "downloading":
      return (
        <>
          <Progress aria-label={S.update.downloadProgress} value={flow.percent} />
          <p className="text-xs text-muted-foreground">
            {flow.percent !== null
              ? `${flow.percent}%`
              : flow.phase === "installing"
                ? S.update.phaseInstalling
                : flow.phase === "downloading"
                  ? S.update.phaseDownloading
                  : S.update.phaseResolving}
          </p>
        </>
      );
    case "ready":
      return (
        <p className="text-muted-foreground">
          {mode === "client"
            ? flow.restart === "manual"
              ? S.update.readyBodyManualClient
              : S.update.readyBodyClient
            : flow.restart === "manual"
              ? S.update.readyBodyManual
              : S.update.readyBodyRelease}
        </p>
      );
    case "restarting":
      return (
        <p className="flex items-center gap-2">
          <Spinner aria-label={S.common.loading} />
          <span className="text-muted-foreground">
            {mode === "client" ? S.update.restartingBodyClient : S.update.restartingBodyRelease}
          </span>
        </p>
      );
    default:
      return null;
  }
}

/** The one button the state offers, or null. */
function nextStep(mode: UpdateMode, flow: UpdateFlow): ReactNode {
  if (flow.kind === "available" && flow.canInstall) {
    return <Button onClick={() => void downloadUpdate()}>{S.update.downloadAndInstall}</Button>;
  }
  // A server's manual restart is the user's, in a terminal; the shell can always be asked again.
  if (flow.kind === "ready" && (flow.restart === "auto" || mode === "client")) {
    return (
      <Button onClick={() => void installUpdate()}>
        {mode === "client" ? S.update.installAndRestart : S.update.restartNow}
      </Button>
    );
  }
  return null;
}
