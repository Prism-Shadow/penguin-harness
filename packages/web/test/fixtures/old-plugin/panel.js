import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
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
  const report = (what) => () => exceptionReport(error, { what });
  return _jsxs("div", {
    children: [
      _jsxs("p", {
        "data-way": "action",
        children: [
          "Pairing failed. ",
          _jsx(ReportIssueAction, { report: report("pairing failed") }),
        ],
      }),
      _jsx("div", {
        "data-way": "load",
        children: _jsx(LoadFailed, {
          title: "Couldn\u2019t load the board.",
          report: report("the board was not loaded"),
        }),
      }),
      _jsx("button", {
        type: "button",
        "data-way": "call",
        onClick: () => openReport(report("a card was lost")()),
        children: "Report",
      }),
      _jsx("button", {
        type: "button",
        "data-way": "toast",
        onClick: () =>
          toastError("Couldn’t save the card.", { report: report("a card was not saved") }),
        children: "Save",
      }),
    ],
  });
}
