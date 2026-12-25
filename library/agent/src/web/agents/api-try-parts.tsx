/**
 * Try it's own small pieces on the kit: the question a waiting call asks, and the caret that
 * marks text still arriving.
 */
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationTitle,
  cn,
} from "@prismshadow/penguin-kit";
import { useRef } from "react";
import { EARLY_RING, useStood } from "@prismshadow/penguin-web/internal";

export type TryDecision = "allow" | "deny";

/**
 * The question on a waiting call (the kit's Confirmation): Allow and Deny, Y and N from the
 * keyboard while the focus is in it. Both stay disabled while the answer is being sent.
 */
export function TryApproval({
  asked,
  onDecide,
  labels,
}: {
  /** The call that waits. */
  asked: string;
  /** Sends the decision; the buttons stay disabled until it settles. */
  onDecide: (decision: TryDecision) => Promise<void>;
  labels: { title: string; allow: string; deny: string };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const counts = useStood(ref, asked);
  return (
    <Confirmation ref={ref} state="approval-requested" className={cn("gap-2", EARLY_RING)}>
      <ConfirmationTitle>{labels.title}</ConfirmationTitle>
      <ConfirmationActions className="gap-2">
        <ConfirmationAction decision="allow" onClick={() => counts() && onDecide("allow")}>
          {labels.allow}
        </ConfirmationAction>
        <ConfirmationAction decision="deny" onClick={() => counts() && onDecide("deny")}>
          {labels.deny}
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  );
}

/** The caret after text that is still arriving. Decorative: the run's state is said elsewhere. */
export function TryCaret() {
  return (
    // ui-allow hand-box: a caret, as tall as the letters beside it
    <span
      aria-hidden
      data-slot="caret"
      className="ms-0.5 inline-block h-[1em] w-0.5 animate-caret-blink bg-foreground align-text-bottom duration-(--duration-caret-blink)"
    />
  );
}
