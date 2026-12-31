/**
 * The details of a failed request: its report, Copy, and the button that helps. It says what the
 * notice said, and offers the bug form only where it may be a fault of ours: most are the
 * provider's or the network's. The machine's version is asked for as it opens.
 */
import { useEffect, useState } from "react";
import type { VersionResponse } from "@prismshadow/penguin-server/api";
import {
  ErrorReportDialog,
  osName,
  S,
  api,
  machineForSession,
} from "@prismshadow/penguin-web/internal";

import { failureHelp } from "./failure-help";
import type { FailureHelp } from "./failure-help";
import { requestFailureReport } from "./request-failure-report";
import type { FailurePress, RequestFailure } from "./request-failure-report";

/** The version report of the machine a Session runs on, asked for while `machine` is set. */
function useMachineVersion(machine: string | null): VersionResponse | null {
  const [answer, setAnswer] = useState<{ machine: string; report: VersionResponse } | null>(null);
  useEffect(() => {
    if (machine === null) return;
    let live = true;
    api.getVersion(machine).then(
      (report) => {
        if (live) setAnswer({ machine, report });
      },
      // Out of reach: the report goes without that machine's OS.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [machine]);
  return answer !== null && answer.machine === machine ? answer.report : null;
}

/** What happened, and what to do about it once the run ended on it. */
function leadOf(failure: RequestFailure, help: FailureHelp): string {
  // The conversation went on by itself: the notice over the message box has said so.
  if (failure.phase === "handoff") return S.chat.contextRefusedHandoff.advice;
  const ended = failure.phase === "gaveUp" || failure.phase === "fatal";
  return S.chat.failure.said(help.what, ended ? help.todo : "");
}

export function RequestFailureDialog({
  failure,
  press = null,
  sessionId,
  sessionModel,
  workspace,
  onClose,
}: {
  /** The failure on show; null while the dialog is closed. */
  failure: RequestFailure | null;
  /** What helps with it, where that is still open (the run ended on it): the main button. */
  press?: FailurePress | null;
  /** The conversation's Session: the machine it runs on is the one whose OS the report names. */
  sessionId: string | null;
  /** The Session's model, for a failure whose records did not say which. */
  sessionModel: { provider: string; modelId: string } | null;
  /** The Session's Workspace path, kept out of the report. */
  workspace: string | null;
  onClose: () => void;
}) {
  const machine = sessionId === null ? null : machineForSession(sessionId);
  const remote = useMachineVersion(failure === null ? null : machine);
  const t = S.chat.failureReport;
  const model = failure?.model ?? sessionModel;
  const help = failure === null ? null : failureHelp({ ...failure, model: model ?? undefined });
  const report =
    failure === null || help === null
      ? null
      : requestFailureReport(model === null ? failure : { ...failure, model }, {
          workspace,
          remote:
            machine === null
              ? null
              : {
                  os: remote === null ? null : osName(remote.runtime),
                  version: remote?.describe ?? null,
                },
          dialog: {
            title: t.title,
            lead: (
              <>
                <p>{leadOf(failure, help)}</p>
                <p>{t.check}</p>
              </>
            ),
            ...(press !== null ? { action: press } : {}),
            issue: help.issue,
          },
        });
  return <ErrorReportDialog report={report} onClose={onClose} />;
}
