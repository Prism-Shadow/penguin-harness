/**
 * A failed app's error: what its last load recorded, as the compiler or the loader wrote it. The
 * Agent that owns the app reads the same message from its folder, so the user can hand it over as
 * it is: "Fix with AI" in the footer does that, through the default Agent
 * (library/agent/src/web/ai-create/workbench-repair.tsx). 「[报告问题]」 follows the error, since it may come
 * from what the platform provides rather than from the app's code.
 */
import { useMemo } from "react";
import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@prismshadow/penguin-kit";
import { ReportIssueAction, toldReport } from "@prismshadow/penguin-ui";
import { WandSparklesIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { useWorkbenchRepair } from "@prismshadow/penguin-library-agent/web/ai-create";
import { workbenchLoadFailure } from "../workbenches";

/** The app whose error the dialog shows, and that error. */
export interface BuildError {
  title: string;
  /** The recorded error; undefined when none was recorded. */
  message: string | undefined;
  agentId: string;
  workbenchId: string;
  /** The machine it lives on; null for this server. */
  machineId: string | null;
}

export function BuildErrorDialog({
  error,
  onClose,
}: {
  /** The app and its recorded error; null: closed. */
  error: BuildError | null;
  onClose: () => void;
}) {
  const { repair, modal } = useWorkbenchRepair();
  const message = error?.message;
  const workbenchId = error?.workbenchId ?? null;
  const machineId = error?.machineId ?? null;
  // Made as the dialog opens on an error, so the report keeps the time it was shown.
  const report = useMemo(
    () =>
      workbenchId === null || message === undefined
        ? null
        : toldReport(workbenchLoadFailure({ workbenchId, machineId, error: message })),
    [workbenchId, machineId, message],
  );
  return (
    <>
      <Dialog
        open={error !== null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{error === null ? "" : S.appCenter.errorTitle(error.title)}</DialogTitle>
            {message === undefined && (
              <DialogDescription>{S.appCenter.errorUnknown}</DialogDescription>
            )}
          </DialogHeader>
          {message !== undefined && (
            <>
              <CodeBlock>
                <CodeBlockHeader>
                  <CodeBlockTitle>{error?.title}</CodeBlockTitle>
                  <CodeBlockActions>
                    <CodeBlockCopyButton value={message} />
                  </CodeBlockActions>
                </CodeBlockHeader>
                <CodeBlockContent className="max-h-[50vh] whitespace-pre-wrap break-words">
                  {message}
                </CodeBlockContent>
              </CodeBlock>
              {report !== null && (
                <p className="text-sm">
                  <ReportIssueAction report={report} />
                </p>
              )}
            </>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{S.common.close}</DialogClose>
            {error !== null && message !== undefined && (
              <Button
                onClick={() => {
                  repair({
                    workbenchId: error.workbenchId,
                    name: error.title,
                    agentId: error.agentId,
                    machineId: error.machineId,
                    error: message,
                  });
                  onClose();
                }}
              >
                <WandSparklesIcon />
                {S.plugins.repair}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {modal}
    </>
  );
}
