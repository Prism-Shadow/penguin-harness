/**
 * The problem report on screen. `ErrorReportDialog` shows one report as it would be shared: the
 * report built in the app's environment, Copy, and the link to the prefilled bug form.
 * `ReportHost`, mounted once beside the toasts, shows whichever report was opened from anywhere
 * (`openReport`).
 *
 * The dialog's title, lead and main button are the shared ones unless the report brings its own (a
 * provider's failure leads with what helps, and files no issue here).
 */
import { useRef } from "react";
import { useStore } from "zustand/react";
import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  toast,
} from "@prismshadow/penguin-kit";
import { writeClipboard } from "../clipboard";
import { S } from "../strings";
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
  const environment = useStore(reportStore, (s) => s.environment);
  // The dialog keeps showing the last report while it leaves.
  const last = useRef(report);
  if (report !== null) last.current = report;
  const shown = report ?? last.current;
  if (shown === null) return null;
  const t = S.report;
  const built = buildReport(shown, environment);
  const action = shown.dialog?.action;
  const copy = async () => {
    if (await writeClipboard(built.markdown)) toast.success(t.copied);
    else toast.error(t.copyFailed);
  };
  return (
    <Dialog open={report !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{shown.dialog?.title ?? t.title}</DialogTitle>
          <DialogDescription render={<div />} className="flex flex-col gap-1">
            {shown.dialog?.lead ?? (
              <>
                <p>{t.lead}</p>
                <p>{t.check}</p>
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <CodeBlock>
          <CodeBlockContent
            role="region"
            aria-label={t.label}
            data-report=""
            wrap
            className="max-h-[50vh] sm:max-h-[56vh]"
          >
            {built.markdown}
          </CodeBlockContent>
        </CodeBlock>
        <DialogFooter>
          <Button variant="outline" onClick={() => void copy()}>
            {t.copy}
          </Button>
          {shown.dialog?.issue !== false && (
            <Button
              variant={action === undefined ? "default" : "outline"}
              nativeButton={false}
              data-file-issue=""
              render={<a href={built.issueUrl} target="_blank" rel="noopener noreferrer" />}
            >
              {t.fileIssue}
            </Button>
          )}
          {action !== undefined && (
            <Button
              data-report-help=""
              onClick={() => {
                onClose();
                action.onClick();
              }}
            >
              {action.label}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The report opened from anywhere: mount once, beside the toasts. */
export function ReportHost() {
  const open = useStore(reportStore, (s) => s.open);
  return <ErrorReportDialog report={open} onClose={closeReport} />;
}
