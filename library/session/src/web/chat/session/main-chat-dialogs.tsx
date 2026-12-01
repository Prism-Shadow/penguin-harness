import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-ui/primitives";
import { S } from "@prismshadow/penguin-web/internal";
import { thinkingLevelLabel } from "@prismshadow/penguin-web/internal-hub";

import type { MainChatView } from "../body/main-chat-view";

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
  return (
    <>
      <Dialog open={credentialGuide} onClose={() => setCredentialGuide(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{S.project.noCredentialTitle}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">{S.project.noCredentialBody}</p>
          </DialogBody>
          <DialogFooter>
            <Button size="sm" onClick={() => setCredentialGuide(false)}>
              {S.project.later}
            </Button>
            <Button
              size="sm"
              variant="primary"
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
      <AlertDialog open={procToKill !== null} onClose={() => setProcToKill(null)}>
        <AlertDialogContent title={S.chat.processStopTitle}>
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">{S.chat.processStopConfirm}</p>
            <p className="mt-2 line-clamp-3 break-all font-mono text-xs text-gray-500 dark:text-gray-400">
              {procToKill?.cmd}
            </p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setProcToKill(null)}>
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (procToKill !== null) void onKillProcess(procToKill.processId);
                setProcToKill(null);
              }}
            >
              {S.chat.processStop}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={thinkingSwitch?.phase === "ask"} onClose={() => setThinkingSwitch(null)}>
        <AlertDialogContent title={S.chat.thinkingSwitchTitle} tone="primary">
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {S.chat.thinkingSwitchBody(
                thinkingLevelLabel(S.chat.thinkingLevelNames, thinkingSwitch?.level) ??
                  thinkingSwitch?.level ??
                  "",
              )}
            </p>
            {stream.taskState !== "idle" && (
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                {S.chat.thinkingSwitchBusyHint}
              </p>
            )}
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setThinkingSwitch(null)}>
              {S.common.cancel}
            </AlertDialogCancel>
            <Button
              size="sm"
              onClick={() => {
                if (thinkingSwitch !== null) applyTurnThinkingLevel(thinkingSwitch.level);
                setThinkingSwitch(null);
              }}
            >
              {S.chat.thinkingSwitchConfirm}
            </Button>
            <AlertDialogAction
              onClick={compactThenThinkingSwitch}
              disabled={stream.taskState !== "idle"}
            >
              {S.chat.thinkingSwitchCompactFirst}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={modelSwitchAsk !== null}
        onClose={() => {
          if (!modelSwitchPosting) setModelSwitchAsk(null);
        }}
      >
        <AlertDialogContent title={S.chat.modelSwitchInSessionTitle} tone="primary">
          <AlertDialogBody>
            <p className="text-sm text-gray-600 dark:text-gray-300">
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
            {stream.taskState !== "idle" && (
              <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                {S.chat.thinkingSwitchBusyHint}
              </p>
            )}
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (!modelSwitchPosting) setModelSwitchAsk(null);
              }}
              disabled={modelSwitchPosting}
            >
              {S.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmModelSwitch()}
              disabled={modelSwitchPosting || stream.taskState !== "idle"}
            >
              {modelSwitchAsk?.shape === "compact"
                ? S.chat.modelSwitchInSessionConfirm
                : S.chat.modelSwitchInSessionDirectConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
