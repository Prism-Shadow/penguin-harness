/**
 * Try it's own small pieces on the kit: the question a waiting call asks, and the caret that
 * marks text still arriving.
 */
import {
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationTitle,
} from "@prismshadow/penguin-kit";

export type TryDecision = "allow" | "deny";

/**
 * The question on a waiting call (the kit's Confirmation): Allow and Deny, Y and N from the
 * keyboard while the focus is in it. Both stay disabled while the answer is being sent.
 */
export function TryApproval({
  onDecide,
  labels,
}: {
  /** Sends the decision; the buttons stay disabled until it settles. */
  onDecide: (decision: TryDecision) => Promise<void>;
  labels: { title: string; allow: string; deny: string };
}) {
  return (
    <Confirmation state="approval-requested" className="gap-2">
      <ConfirmationTitle>{labels.title}</ConfirmationTitle>
      <ConfirmationActions className="gap-2">
        <ConfirmationAction decision="allow" onClick={() => onDecide("allow")}>
          {labels.allow}
        </ConfirmationAction>
        <ConfirmationAction decision="deny" onClick={() => onDecide("deny")}>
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
