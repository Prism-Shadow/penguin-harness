/**
 * The retry row a machine shows while the server brings it back — the card's middle, the Machine
 * dialog's Reconnection section: where things stand in one sentence, the reason after it in sight,
 * and the presses beside it. Kit parts composed here (the kit has no retry row yet).
 *
 * Five phases, each one mark and one sentence:
 *
 * - `trying` — an attempt is starting or running: the spinner; the only press stops retrying.
 * - `waiting` — the next attempt is scheduled: the hourglass in the warning hue and the sentence
 *   with the seconds in it, ticking each second (kit `Countdown`, whose box keeps the width of
 *   the wait's first reading); once the moment has come, the plain sentence. Retry now and Stop
 *   retrying.
 * - `gaveUp` — the attempts reached their limit and failed: the cross in the destructive hue, and
 *   Retry.
 * - `cancelled` — a person stopped retrying: the pause mark in the warning hue; Retry.
 * - `blocked` — retrying cannot help until someone acts: the cross; a Retry only where the caller
 *   offers one.
 *
 * Only the mark carries colour. The sentence is in the body ink while an attempt is live and
 * recedes to the muted ink once the row settled. The reason follows the sentence after a middle
 * dot, clamped to two lines with Show more (kit `ClampedText`).
 *
 * A press belongs to one attempt: it disables both presses — the pressed one spinning while its
 * promise is pending — until the attempt changes; a promise that rejects releases them, since the
 * request did not go through.
 */
import { useState } from "react";
import {
  Button,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  Countdown,
  Spinner,
  cn,
} from "@prismshadow/penguin-kit";
import { CircleXIcon, HourglassIcon, CirclePauseIcon, type LucideIcon } from "lucide-react";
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
  /** The last failure, or the fix, after the sentence; null for none. */
  reason?: string | null;
  /** The main press: "Retry now" while waiting, "Retry" after a stop; null for none. */
  retry?: RetryAction | null;
  /** The quieter second press ("Stop retrying"); null for none. */
  secondary?: RetryAction | null;
  /** The type rung: `xs` in a card's middle, `sm` at a dialog's body size. */
  size?: "xs" | "sm";
  className?: string;
}

/** The phases with an attempt live: the sentence speaks in the body ink. */
const LIVE: ReadonlySet<RetryPhase> = new Set<RetryPhase>(["trying", "waiting"]);

const MARK: Record<Exclude<RetryPhase, "trying">, { icon: LucideIcon; ink: string }> = {
  waiting: { icon: HourglassIcon, ink: "text-warning" },
  gaveUp: { icon: CircleXIcon, ink: "text-destructive" },
  // A person's own stop: nothing runs until they retry.
  cancelled: { icon: CirclePauseIcon, ink: "text-warning" },
  blocked: { icon: CircleXIcon, ink: "text-destructive" },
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
 * The waiting sentence: the words around a kit `Countdown` of the seconds, as wide as the first
 * reading; the plain sentence once the moment has come. Not a live region: the row announces its
 * phase, never the seconds.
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
  const first = secondsOf(nextAt - Date.now());
  return (
    <span aria-live="off" data-retry-countdown="" className="tabular-nums">
      {around === null ? (
        countdown(Number(first))
      ) : (
        <>
          {around.before}
          <Countdown
            to={nextAt}
            format={secondsOf}
            onComplete={() => setDue(nextAt)}
            className="text-end"
            style={{ minWidth: `${first.length}ch` }}
          />
          {around.after}
        </>
      )}
    </span>
  );
}

function PhaseMark({ phase }: { phase: RetryPhase }) {
  if (phase === "trying") {
    // The sentence beside it names what runs; the spinner adds no second announcement.
    return <Spinner aria-hidden="true" role={undefined} className="size-3.5 text-muted-foreground" />;
  }
  const { icon: Icon, ink } = MARK[phase];
  return <Icon aria-hidden="true" className={cn("size-3.5", ink)} />;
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
        type="button"
        variant="link"
        size="xs"
        data-retry-action={which}
        disabled={action.disabled === true || current !== null}
        aria-busy={spinning || undefined}
        onClick={(event) => {
          // The card opens its dialog on a click on its body; a press is not that click.
          event.stopPropagation();
          pressOn(which, action);
        }}
        className={cn("px-0", size === "sm" && "text-sm", which === "secondary" && "text-muted-foreground")}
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
  const sentence =
    target !== null && countdown !== undefined ? (
      <WaitSentence key={target} nextAt={target} countdown={countdown} label={label} />
    ) : (
      label
    );
  const hasActions = retry !== null || secondary !== null;
  return (
    <div
      role="status"
      data-retry-phase={phase}
      className={cn(
        "flex min-w-0 items-start gap-1.5",
        size === "sm" ? "text-sm" : "text-xs",
        className,
      )}
    >
      <span className="inline-flex h-[1lh] shrink-0 items-center">
        <PhaseMark phase={phase} />
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-3">
        <span className={cn("min-w-0", LIVE.has(phase) ? "text-foreground" : "text-muted-foreground")}>
          {reason === null ? (
            sentence
          ) : (
            <ClampedText lines={2}>
              <ClampedTextContent>
                {sentence}
                <span data-slot="detail" className="text-muted-foreground">{` · ${reason}`}</span>
              </ClampedTextContent>
              <ClampedTextTrigger />
            </ClampedText>
          )}
        </span>
        {hasActions && (
          <span className="flex min-w-0 flex-wrap items-center gap-x-3">
            <RetryActions
              retry={retry}
              secondary={secondary}
              attemptKey={`${phase}:${nextAt ?? ""}:${label}`}
              size={size}
            />
          </span>
        )}
      </span>
    </div>
  );
}
