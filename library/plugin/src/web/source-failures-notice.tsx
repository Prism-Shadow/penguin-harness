/**
 * The line after the market's list when a source gave nothing: how many, and folded behind it which
 * ones and why, in the server's own words. A source out of reach and one refused are fixed in
 * different places.
 */
import { useMemo } from "react";
import type { PluginIndexResponse } from "@prismshadow/penguin-library-plugin/types";
import { TriangleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  Fold,
  FoldContent,
  FoldTrigger,
} from "@prismshadow/penguin-kit";
import { ReportIssueAction, toldReport, S } from "@prismshadow/penguin-web/internal";

type Failures = PluginIndexResponse["failures"];

/** Which sources and why, folded; `centered` under the sentence of an empty list. */
export function SourceFailureDetails({
  failures,
  centered = false,
}: {
  failures: Failures;
  centered?: boolean;
}) {
  // Each report is made when its failure arrives (a new listing), not when it is pressed, so the
  // time it states is when the server said so.
  const reported = useMemo(
    () =>
      failures.map((failure) => ({
        ...failure,
        report: toldReport({
          what: "a plugin index source could not be read",
          detail: failure.error,
          facts: [["Source", failure.source]],
        }),
      })),
    [failures],
  );
  return (
    <Fold {...(centered ? { className: "flex w-full flex-col items-center" } : {})}>
      <FoldTrigger size="xs">{S.pluginRegistry.sourceDetails}</FoldTrigger>
      <FoldContent keepMounted>
        <ul aria-label={S.pluginRegistry.sourceFailures} className="flex flex-col gap-2 pt-1">
          {reported.map((failure) => (
            <li key={failure.source} className="min-w-0 select-text">
              <span className="font-mono break-all">{failure.source}</span>
              <span className="block break-words">
                {failure.error} <ReportIssueAction report={failure.report} />
              </span>
            </li>
          ))}
        </ul>
      </FoldContent>
    </Fold>
  );
}

export function SourceFailuresNotice({
  failures,
  onRetry,
}: {
  failures: Failures;
  onRetry: () => void;
}) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle className="font-normal">
        {S.pluginRegistry.sourceUnavailable(failures.length)}
      </AlertTitle>
      <AlertDescription>
        <SourceFailureDetails failures={failures} />
      </AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={onRetry}>
          {S.common.retry}
        </Button>
      </AlertAction>
    </Alert>
  );
}
