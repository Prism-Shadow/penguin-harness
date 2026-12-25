/**
 * A screen of a plugin built before the app had its own reports: each way such a plugin opens one,
 * all from `@prismshadow/penguin-ui`. `panel.js` beside it is this file as the server's plugin
 * compiler writes it (library/plugin/src/web-compile.ts); a test that imports "./panel.js" gets
 * that build.
 */
import { useState } from "react";
import {
  LoadFailed,
  ReportIssueAction,
  exceptionReport,
  openReport,
  toastError,
} from "@prismshadow/penguin-ui";

export function OldPluginPanel() {
  const [error] = useState(() => new Error("the board could not be read"));
  const report = (what: string) => () => exceptionReport(error, { what });
  return (
    <div>
      <p data-way="action">
        Pairing failed. <ReportIssueAction report={report("pairing failed")} />
      </p>
      <div data-way="load">
        <LoadFailed title="Couldn’t load the board." report={report("the board was not loaded")} />
      </div>
      <button type="button" data-way="call" onClick={() => openReport(report("a card was lost")())}>
        Report
      </button>
      <button
        type="button"
        data-way="toast"
        onClick={() =>
          toastError("Couldn’t save the card.", { report: report("a card was not saved") })
        }
      >
        Save
      </button>
    </div>
  );
}
