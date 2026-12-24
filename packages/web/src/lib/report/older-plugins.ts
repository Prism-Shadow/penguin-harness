/**
 * Reports from plugins built before the app's own reports. Such a plugin's screen gets
 * `@prismshadow/penguin-ui` from the app's import map, and its "Report" (`ReportIssueAction`,
 * `LoadFailed`, `openReport`) opens the report in that library's store, where no dialog listens
 * any more. `OlderPluginReports` hands every report opened there to the app's own store, so the
 * app's `ReportHost` shows it, and tells that store which page is on screen, which
 * `exceptionReport` writes into the report. Mount it once, beside `ReportHost`.
 *
 * It goes together with `@prismshadow/penguin-ui` in the import map.
 */
import { useEffect } from "react";
import * as older from "@prismshadow/penguin-ui";
import { currentReportRoute, openReport } from "./report-store";

export function OlderPluginReports() {
  useEffect(() => {
    const take = () => {
      const { open } = older.reportStore.getState();
      if (open === null) return;
      older.closeReport();
      openReport(open);
    };
    older.setReportRoute(currentReportRoute);
    take();
    const stop = older.reportStore.subscribe(take);
    return () => {
      stop();
      older.setReportRoute(null);
    };
  }, []);
  return null;
}
