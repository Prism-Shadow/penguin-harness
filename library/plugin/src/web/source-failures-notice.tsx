/**
 * The line after the plugin market's list when a source answered with nothing: how many sources, and —
 * one press away, behind 「[详情]」 — which ones and why. A count alone leaves the reader to guess
 * between a network that cannot reach the address and a document the server refused, and those
 * are fixed in different places; the server's own sentence says which.
 *
 * Folded by default, in the kit's `Fold`: the count is what the page owes every visit, the reasons
 * are for whoever goes looking. The fold's trigger carries `aria-expanded` and `aria-controls`;
 * its list stays mounted while folded, so the control always resolves. Each source is one item:
 * its address, then the reason as the server wrote it — plain text, selectable for an issue —
 * and 「[报告问题]」 after it, since each is a failure the app was told about.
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
import { ReportIssueAction, toldReport } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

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
