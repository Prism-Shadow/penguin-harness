/**
 * The composer's notice after a refusal hand-off, in two parts the alert places itself.
 *
 * `RefusedHandoffNotice` is the body: one sentence saying what happened and what to change (the
 * model's context window, or the Agent's compaction threshold). The provider's own words are not
 * in it: they are raw, long and in the provider's language, and they are one press away.
 *
 * `RefusedHandoffDetails` is that press, 「详情」, for the alert's action row beside Open Agent
 * settings and Dismiss: it opens the request's failure details, which hold the whole message,
 * the raw body included, Copy, and the GitHub path. A host that cannot show them passes no
 * handler and gets no press.
 */
import type { ReactElement } from "react";
import { Button } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export function RefusedHandoffNotice(): ReactElement {
  return <span data-slot="advice">{S.chat.contextRefusedHandoff.advice}</span>;
}

export function RefusedHandoffDetails({
  onDetails,
}: {
  /** Opens the failure details; undefined where the host cannot show them. */
  onDetails?: (() => void) | undefined;
}): ReactElement | null {
  if (onDetails === undefined) return null;
  return (
    <Button size="sm" variant="outline" data-failure-details="" onClick={onDetails}>
      {S.chat.failureReport.open}
    </Button>
  );
}
