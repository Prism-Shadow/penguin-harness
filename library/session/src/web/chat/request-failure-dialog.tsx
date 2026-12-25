/**
 * The details of a failed model request — what 「[详情]」 on its line in the conversation opens:
 * the UI package's report dialog (`ErrorReportDialog`) for the request's report
 * (request-failure-report.ts), with Copy and the button that helps.
 *
 * The version and how PenguinHarness is installed are the app's own (the report store's
 * environment, set at the app's root). The OS is the machine's the Session runs on: this
 * server's, or, for a Session on another machine, that machine's version report, asked for when
 * the dialog opens; until it answers the report goes without it.
 *
 * Its lead says what the notice said, what happened and what to do, and its main button is the
 * notice's (failure-help.ts): most such failures are the provider's or the network's, which the
 * kit's shared lead (an error like this is likely a defect) would misstate. The bug form is
 * offered only where the failure may be a fault of ours.
 */
import { useEffect, useState } from "react";
import { ErrorReportDialog, osName } from "@prismshadow/penguin-ui";
import type { VersionResponse } from "@prismshadow/penguin-server/api";
import { S, api, machineForSession } from "@prismshadow/penguin-web/internal";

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
