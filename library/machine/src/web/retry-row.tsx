/**
 * Where bringing a machine back stands, with its presses: the kit's "retrying in" composition
 * (`Status` + `Countdown` + `Button`, as the Elapsed Time page's countdown example and the
 * Degraded service pattern write it). The machine's row and the Machine sheet's Reconnection
 * section show it.
 *
 * Each phase is one `Status` — its mark and its sentence:
 *
 * - `trying` — an attempt runs: `running`, quiet, its spinner the only motion.
 * - `waiting` — the next attempt is scheduled: `pending`, the seconds ticking in the sentence
 *   (kit `Countdown`); once the moment has come, the plain sentence.
 * - `gaveUp` — the attempts ran out: `error`.
 * - `cancelled` — a person stopped retrying: `stopped`.
 * - `blocked` — retrying cannot help until someone acts (a refused password): `error`.
 *
 * The last failure, or the fix, is a muted line under the status, cut at two lines with Show more
 * (kit `ClampedText`). The presses follow: Retry now (or Retry) in the outline look, Stop retrying
 * as a ghost. A press belongs to one attempt: it holds both until the attempt changes, spinning
 * while its promise is pending; a promise that rejects releases them, since the request did not
 * go through. The whole is a `role="status"` region: a change of phase is announced, never the
 * seconds.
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
  /** This action's own request is in flight, as the caller knows it: it spins. */
  busy?: boolean;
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

/** The sentence around its seconds, so the seconds can tick in a slot of their own. */
function countdownParts(
  countdown: (seconds: number) => string,
): { before: string; after: string } | null {
  const probe = String(PROBE);
  const sentence = countdown(PROBE);
  const at = sentence.indexOf(probe);
  if (at < 0) return null;
  return { before: sentence.slice(0, at), after: sentence.slice(at + probe.length) };
}

const secondsOf = (ms: number) => String(Math.max(0, Math.ceil(ms / 1000)));

/**
 * The waiting sentence: the words around a kit `Countdown` of the seconds; the plain sentence
 * once the moment has come.
 */
function WaitSentence({
  nextAt,
  countdown,
  label,
}: {
  nextAt: number;
  countdown: (seconds: number) => string;
  label: string;
}) {
  const [due, setDue] = useState<number | null>(() => (nextAt <= Date.now() ? nextAt : null));
  if (due === nextAt) return <>{label}</>;
  const around = countdownParts(countdown);
  return (
    <span aria-live="off" data-retry-countdown="">
      {around === null ? (
        countdown(Number(secondsOf(nextAt - Date.now())))
      ) : (
        <>
          {around.before}
          <Countdown to={nextAt} format={secondsOf} onComplete={() => setDue(nextAt)} />
          {around.after}
        </>
      )}
    </span>
  );
}

type Which = "retry" | "secondary";

/** The press the row is holding for: which one, and whether its promise is still pending. */
interface Press {
  which: Which;
  pending: boolean;
  token: number;
}

let pressTokens = 0;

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
  const [seenKey, setSeenKey] = useState(attemptKey);
  // A new attempt began: whatever was pressed belonged to the last one.
  const current = seenKey === attemptKey ? press : null;
  if (seenKey !== attemptKey) {
    setSeenKey(attemptKey);
    setPress(null);
  }
  const pressOn = (which: Which, action: RetryAction) => {
    if (current !== null) return;
    const token = ++pressTokens;
    const outcome = action.onClick();
    if (!isThenable(outcome)) {
      setPress({ which, pending: false, token });
      return;
    }
    setPress({ which, pending: true, token });
    outcome.then(
      () => setPress((was) => (was?.token === token ? { ...was, pending: false } : was)),
      () => setPress((was) => (was?.token === token ? null : was)),
    );
  };
  const button = (which: Which, action: RetryAction) => {
    const spinning = action.busy === true || (current?.which === which && current.pending);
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
