/**
 * Where bringing a machine back stands, with its presses: in the machine's row and in the Machine
 * sheet. A press belongs to one attempt: it holds both until the attempt changes; a promise that
 * rejects releases them, since the request did not go through. A change of phase is announced, never
 * the seconds.
 */
import { useState } from "react";
import {
  Button,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  Countdown,
  Spinner,
  Status,
  StatusIcon,
  cn,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import type { RetryPhase } from "./machines-view";

export interface RetryAction {
  label: string;
  /**
   * The press. A returned promise keeps it spinning until it settles; one that rejects releases
   * the press, so a refused request can be tried again.
   */
  onClick: () => unknown;
  /** Something else is in flight on this surface: the press is not taken. */
  disabled?: boolean;
}

export interface RetryRowProps {
  phase: RetryPhase;
  /** Where things stand, in one sentence; while waiting, what the row says once the moment came. */
  label: string;
  /** `waiting`: the sentence for n seconds left, the seconds in it. */
  countdown?: (seconds: number) => string;
  /** `waiting`: when the next attempt runs, in epoch ms. */
  nextAt?: number | null;
  /** The last failure, or the fix, under the sentence; null for none. */
  reason?: string | null;
  /** The main press: "Retry now" while waiting, "Retry" after a stop; null for none. */
  retry?: RetryAction | null;
  /** The quieter second press ("Stop retrying"); null for none. */
  secondary?: RetryAction | null;
  /** `xs` in a machine's row, `sm` in the sheet's section. */
  size?: "xs" | "sm";
  className?: string;
}

/** Each phase as the Status pattern words it: running stays quiet, what needs the person is coloured. */
const STATUS: Record<RetryPhase, RunStatus> = {
  trying: "running",
  waiting: "pending",
  gaveUp: "error",
  cancelled: "stopped",
  blocked: "error",
};

/** A number no countdown sentence holds by itself: where it lands is where the seconds go. */
const PROBE = 987_654_321;

const secondsOf = (ms: number) => String(Math.max(0, Math.ceil(ms / 1000)));

/** The waiting sentence with its seconds ticking; the plain one once the moment has come. */
function WaitSentence({
  nextAt,
  countdown,
  label,
}: {
  nextAt: number;
  countdown: (seconds: number) => string;
  label: string;
}) {
  const [due, setDue] = useState(() => nextAt <= Date.now());
  if (due) return <>{label}</>;
  const [before, after] = countdown(PROBE).split(String(PROBE));
  return (
    <span aria-live="off" data-retry-countdown="">
      {before}
      <Countdown to={nextAt} format={secondsOf} onComplete={() => setDue(true)} />
      {after}
    </span>
  );
}

type Which = "retry" | "secondary";

/** The press the row is holding for, and whether its promise is still pending. */
interface Press {
  which: Which;
  attemptKey: string;
  pending: boolean;
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null)?.then === "function";

/** The presses of one attempt: a press holds both until `attemptKey` changes or its promise rejects. */
function RetryActions({
  retry,
  secondary,
  attemptKey,
  size,
}: {
  retry: RetryAction | null;
  secondary: RetryAction | null;
  attemptKey: string;
  size: "xs" | "sm";
}) {
  const [press, setPress] = useState<Press | null>(null);
  const current = press?.attemptKey === attemptKey ? press : null;
  const pressOn = (which: Which, action: RetryAction) => {
    const outcome = action.onClick();
    const made: Press = { which, attemptKey, pending: isThenable(outcome) };
    setPress(made);
    if (!isThenable(outcome)) return;
    outcome.then(
      () => setPress((was) => (was === made ? { ...made, pending: false } : was)),
      () => setPress((was) => (was === made ? null : was)),
    );
  };
  const button = (which: Which, action: RetryAction) => {
    const spinning = current?.which === which && current.pending;
    return (
      <Button
        key={which}
        variant={which === "retry" ? "outline" : "ghost"}
        size={size}
        data-retry-action={which}
        disabled={action.disabled === true || current !== null}
        aria-busy={spinning || undefined}
        onClick={(event) => {
          // A machine's row opens its sheet on a click on its body; a press is not that click.
          event.stopPropagation();
          pressOn(which, action);
        }}
      >
        {spinning && <Spinner />}
        {action.label}
      </Button>
    );
  };
  return (
    <>
      {retry !== null && button("retry", retry)}
      {secondary !== null && button("secondary", secondary)}
    </>
  );
}

export function RetryRow({
  phase,
  label,
  countdown,
  nextAt = null,
  reason = null,
  retry = null,
  secondary = null,
  size = "xs",
  className,
}: RetryRowProps) {
  const target = phase === "waiting" ? nextAt : null;
  const hasActions = retry !== null || secondary !== null;
  return (
    <div
      role="status"
      data-retry-phase={phase}
      className={cn("flex min-w-0 flex-col gap-1.5", className)}
    >
      <Status status={STATUS[phase]} className={cn("text-foreground", size === "sm" && "text-sm")}>
        <StatusIcon />
        <span className="min-w-0">
          {target !== null && countdown !== undefined ? (
            <WaitSentence key={target} nextAt={target} countdown={countdown} label={label} />
          ) : (
            label
          )}
        </span>
      </Status>
      {reason !== null && (
        <ClampedText lines={2} className="text-xs text-muted-foreground">
          <ClampedTextContent>{reason}</ClampedTextContent>
          <ClampedTextTrigger />
        </ClampedText>
      )}
      {hasActions && (
        <div className="flex flex-wrap items-center gap-2">
          <RetryActions
            retry={retry}
            secondary={secondary}
            attemptKey={`${phase}:${nextAt ?? ""}:${label}`}
            size={size}
          />
        </div>
      )}
    </div>
  );
}
