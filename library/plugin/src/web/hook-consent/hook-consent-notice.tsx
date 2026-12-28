/**
 * The line over a conversation's composer while a change to its Agent's hooks waits for the user.
 * It asks for nothing at once: the Task goes on, the change does not run, and the line can be
 * put away for this page (the Hooks sub-page keeps the proposal).
 */
import { useState } from "react";
import type { HookProposalItem } from "@prismshadow/penguin-library-plugin/types";
import { Notice } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { HookProposalReview, proposalTitle } from "./hook-proposal-review";
import { useHookConsent } from "./store";
import type { ConsentTarget } from "./store";

/** The proposals put away on this page, by id. */
const putAway = new Set<string>();

export function HookConsentNotice({ projectId, agentId, machineId }: ConsentTarget) {
  const target = { projectId, agentId, machineId };
  const view = useHookConsent(target);
  const [reviewing, setReviewing] = useState<HookProposalItem | null>(null);
  const [, redraw] = useState(0);
  const waiting = (view?.proposals ?? []).filter(
    (p) => p.status === "pending" && !putAway.has(p.id),
  );
  const [first] = waiting;
  const t = S.hookConsent;
  return (
    <>
      {first !== undefined && (
        <Notice
          tone="attention"
          role="status"
          className="mb-2"
          action={{ label: t.review, onClick: () => setReviewing(first) }}
          dismiss={{
            ariaLabel: t.later,
            onClick: () => {
              for (const p of waiting) putAway.add(p.id);
              redraw((n) => n + 1);
            },
          }}
        >
          {waiting.length > 1
            ? t.waitingMany(waiting.length)
            : first.found
              ? proposalTitle(first)
              : t.waiting(first.says.title)}
        </Notice>
      )}
      {reviewing !== null && (
        <HookProposalReview
          key={reviewing.id}
          target={target}
          proposal={reviewing}
          onClose={() => setReviewing(null)}
        />
      )}
    </>
  );
}
