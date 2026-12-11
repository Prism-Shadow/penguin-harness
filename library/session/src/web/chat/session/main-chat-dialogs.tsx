/**
 * The chat page's dialogs: the once-per-lifetime credential guide, the confirmation before a
 * background process is stopped, and the two confirmations a mid-conversation switch waits
 * behind — the thinking level (issue #310) and the model.
 */
import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { thinkingLevelLabel } from "@prismshadow/penguin-web/internal-hub";

import type { MainChatView } from "../body/main-chat-view";

/**
 * A confirmation on the kit's AlertDialog: Cancel, an optional second choice, and the confirm
 * action — destructive for what cannot be undone, the primary ink otherwise. `confirmDisabled`
 * holds only the confirm (the body says why); `busy` holds every choice and Esc while it saves.
 */
function ConfirmDialog({
  open,
  title,
  destructive = false,
  confirmLabel,
  confirmDisabled = false,
  busy = false,
  secondaryLabel,
  onSecondary,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  destructive?: boolean;
  confirmLabel: string;
  confirmDisabled?: boolean;
  busy?: boolean;
  secondaryLabel?: string;
  onSecondary?: () => void;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription render={<div />}>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          {secondaryLabel !== undefined && onSecondary !== undefined && (
            <Button variant="outline" disabled={busy} onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          )}
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function renderMainChatDialogs(scope: MainChatView) {
  const {
    navigate,
    credentialGuide,
    setCredentialGuide,
    procToKill,
    setProcToKill,
    thinkingSwitch,
    setThinkingSwitch,
    modelSwitchAsk,
    setModelSwitchAsk,
    modelSwitchPosting,
    selected,
    stream,
    onKillProcess,
    applyTurnThinkingLevel,
    compactThenThinkingSwitch,
    modelDisplay,
    confirmModelSwitch,
  } = scope;
  const busyHint = stream.taskState !== "idle" && (
    <p className="mt-2">{S.chat.thinkingSwitchBusyHint}</p>
  );
  return (
    <>
      <Dialog open={credentialGuide} onOpenChange={(open) => !open && setCredentialGuide(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{S.project.noCredentialTitle}</DialogTitle>
            <DialogDescription>{S.project.noCredentialBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCredentialGuide(false)}>
              {S.project.later}
            </Button>
            <Button
              onClick={() => {
                setCredentialGuide(false);
                navigate("/models");
              }}
            >
              {S.project.goToModels}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={procToKill !== null}
        title={S.chat.processStopTitle}
        destructive
        onClose={() => setProcToKill(null)}
        onConfirm={() => {
          if (procToKill !== null) void onKillProcess(procToKill.processId);
          setProcToKill(null);
        }}
        confirmLabel={S.chat.processStop}
      >
        <p>{S.chat.processStopConfirm}</p>
        <p className="mt-2 line-clamp-3 break-all font-mono text-xs">{procToKill?.cmd}</p>
      </ConfirmDialog>
      {/* Mid-chat thinking-level switch (issue #310), three choices: compact first and switch
          when it finishes (the recommended, cheap path), switch anyway, or cancel. The compact
          choice is unavailable while the session is busy — the server only compacts an idle
          session — and the body then says so. */}
      <ConfirmDialog
        open={thinkingSwitch?.phase === "ask"}
        title={S.chat.thinkingSwitchTitle}
        confirmLabel={S.chat.thinkingSwitchCompactFirst}
        confirmDisabled={stream.taskState !== "idle"}
        onConfirm={compactThenThinkingSwitch}
        secondaryLabel={S.chat.thinkingSwitchConfirm}
        onSecondary={() => {
          if (thinkingSwitch !== null) applyTurnThinkingLevel(thinkingSwitch.level);
          setThinkingSwitch(null);
        }}
        onClose={() => setThinkingSwitch(null)}
      >
        <p>
          {S.chat.thinkingSwitchBody(
            thinkingLevelLabel(S.chat.thinkingLevelNames, thinkingSwitch?.level) ??
              thinkingSwitch?.level ??
              "",
          )}
        </p>
        {busyHint}
      </ConfirmDialog>
      {/* In-conversation model switch (the toolbar's model picker): compact and switch, or
          cancel. The two shapes with nothing to compact read "switch" instead. A session that
          starts running while the dialog is up disables the confirm, and the body says why. */}
      <ConfirmDialog
        open={modelSwitchAsk !== null}
        title={S.chat.modelSwitchInSessionTitle}
        confirmLabel={
          modelSwitchAsk?.shape === "compact"
            ? S.chat.modelSwitchInSessionConfirm
            : S.chat.modelSwitchInSessionDirectConfirm
        }
        confirmDisabled={stream.taskState !== "idle"}
        busy={modelSwitchPosting}
        onConfirm={() => void confirmModelSwitch()}
        onClose={() => {
          if (!modelSwitchPosting) setModelSwitchAsk(null);
        }}
      >
        <p>
          {modelSwitchAsk === null || selected === null
            ? null
            : modelSwitchAsk.shape === "empty"
              ? S.chat.modelSwitchInSessionDirectBody(modelDisplay(modelSwitchAsk.to))
              : modelSwitchAsk.shape === "compacted"
                ? S.chat.modelSwitchInSessionCompactedBody(modelDisplay(modelSwitchAsk.to))
                : S.chat.modelSwitchInSessionBody(
                    modelDisplay({ provider: selected.provider, modelId: selected.modelId }),
                    modelDisplay(modelSwitchAsk.to),
                  )}
        </p>
        {busyHint}
      </ConfirmDialog>
    </>
  );
}
