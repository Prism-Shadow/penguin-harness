/**
 * 「报告问题」 after whatever said that something failed. It is offered for every failure and never
 * for a refusal (`isReportable`); the caller decides that and passes the report, or a function
 * that builds it when pressed.
 */
import { Link } from "@prismshadow/penguin-kit";
import { S } from "../strings";
import type { ErrorReport } from "./error-report";
import { openReport } from "./report-store";

export function ReportIssueAction({ report }: { report: ErrorReport | (() => ErrorReport) }) {
  return (
    <Link
      tone="destructive"
      render={
        <button
          type="button"
          data-report-issue=""
          onClick={() => openReport(typeof report === "function" ? report() : report)}
        />
      }
    >
      {S.report.action}
    </Link>
  );
}
