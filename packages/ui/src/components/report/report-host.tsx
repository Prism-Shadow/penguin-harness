/**
 * The problem report on screen: `ErrorReportDialog` shows one report as it would be shared — the
 * report built in the host's environment, Copy, and the link to the prefilled bug form — and
 * `ReportHost`, mounted once beside the toasts, shows whichever report was opened from anywhere
 * (`openReport`).
 *
 * The dialog's title, lead and main button are the shared ones unless the report brings its own (a
 * provider's failure leads with what helps, and files no issue here). Copy writes the report as Markdown through
 * the app's clipboard writer and says whether it landed. The link opens in a new tab; a desktop
 * shell hands a page outside the app to the system browser.
 */
import { useRef } from "react";
import { useStore } from "zustand/react";
import { Button, buttonClass } from "../actions/button/button";
import { useClipboardWriter } from "../actions/copy-button/copy-button";
import { ReportDialog } from "../overlays/report-dialog/report-dialog";
import { toastError, toastSuccess } from "../overlays/toaster/toaster";
import { useUiStrings } from "../../strings";
import { buildReport } from "./error-report";
import type { ErrorReport } from "./error-report";
import { closeReport, reportStore } from "./report-store";

export function ErrorReportDialog({
  report,
  onClose,
}: {
  /** The report on show; null while closed. */
  report: ErrorReport | null;
  onClose: () => void;
}) {
  const strings = useUiStrings().report;
  const write = useClipboardWriter();
  const environment = useStore(reportStore, (s) => s.environment);
  // The dialog keeps showing the last report while it leaves (Modal's exit).
  const last = useRef(report);
  if (report !== null) last.current = report;
  const shown = report ?? last.current;
  if (shown === null) return null;
  const built = buildReport(shown, environment);
  const action = shown.dialog?.action;
  const copy = () => {
    void write(built.markdown).then((ok) =>
      ok ? toastSuccess(strings.copied) : toastError(strings.copyFailed),
    );
  };
  return (
    <ReportDialog
      open={report !== null}
      onClose={onClose}
      title={shown.dialog?.title ?? strings.title}
      description={
        shown.dialog?.lead ?? (
          <>
            <p>{strings.lead}</p>
            <p>{strings.check}</p>
          </>
        )
      }
      report={built.markdown}
      reportLabel={strings.label}
      actions={
        <>
          <Button size="sm" onClick={copy}>
            {strings.copy}
          </Button>
          {shown.dialog?.issue !== false && (
            <a
              href={built.issueUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-file-issue=""
              className={buttonClass(action === undefined ? "primary" : "secondary", "sm")}
            >
              {strings.fileIssue}
            </a>
          )}
          {action !== undefined && (
            <Button
              size="sm"
              variant="primary"
              data-report-help=""
              onClick={() => {
                onClose();
                action.onClick();
              }}
            >
              {action.label}
            </Button>
          )}
        </>
      }
    />
  );
}

/** The report opened from anywhere: mount once, beside the toasts. */
export function ReportHost() {
  const open = useStore(reportStore, (s) => s.open);
  return <ErrorReportDialog report={open} onClose={closeReport} />;
}
