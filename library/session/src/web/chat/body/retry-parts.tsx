/**
 * A thing that is tried again: how long until then, the presses of the attempt, and the line that
 * says where it stands.
 */
import { useEffect, useState } from "react";
import { CircleXIcon, HourglassIcon, PauseIcon } from "lucide-react";
import {
  Countdown,
  Marker,
  MarkerContent,
  MarkerIcon,
  Spinner,
  cn,
} from "@prismshadow/penguin-kit";
import { LineAction } from "./transcript-parts";

/** `Date.now()`, re-read once a second on the second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      id = setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    id = setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => clearTimeout(id);
  }, [active]);
  return active ? now : Date.now();
}

/** Whole seconds left until `targetMs` (rounded up), on the page's one second-aligned clock; null with no target. */
export function useCountdown(targetMs: number | null | undefined): number | null {
  const ahead = targetMs !== null && targetMs !== undefined && targetMs > Date.now();
  const now = useNow(ahead);
  if (targetMs === null || targetMs === undefined) return null;
  return Math.max(0, Math.ceil((targetMs - now) / 1000));
}

/** One press of a retry row. A returned promise keeps it spinning; one that rejects releases it. */
export interface RetryPress {
  label: string;
  onClick: () => unknown;
  disabled?: boolean;
  busy?: boolean;
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null)?.then === "function";

/** They belong to one attempt: a press holds both until `attemptKey` changes, or it is refused. */
export function RetryPresses({
  retry = null,
  secondary = null,
  attemptKey,
}: {
  retry?: RetryPress | null;
  secondary?: RetryPress | null;
  attemptKey: string | number;
}) {
  const [press, setPress] = useState<{ which: string; pending: boolean } | null>(null);
  const [seenKey, setSeenKey] = useState(attemptKey);
  if (seenKey !== attemptKey) {
    setSeenKey(attemptKey);
    setPress(null);
  }
  const pressOn = (which: string, action: RetryPress) => {
    const outcome = action.onClick();
    const made = { which, pending: isThenable(outcome) };
    setPress(made);
    // An answer that comes in a later attempt says nothing of that one's press.
    if (isThenable(outcome))
      outcome.then(
        () => setPress((was) => (was === made ? { which, pending: false } : was)),
        () => setPress((was) => (was === made ? null : was)),
      );
  };
  const button = (which: string, action: RetryPress) => (
    <LineAction
      key={which}
      data-retry-action={which}
      disabled={action.disabled === true || press !== null}
      busy={action.busy === true || (press?.which === which && press.pending)}
      onClick={() => pressOn(which, action)}
    >
      {action.label}
    </LineAction>
  );
  return (
    <>
      {retry !== null && button("retry", retry)}
      {secondary !== null && button("secondary", secondary)}
    </>
  );
}

/**
 * A sentence whose seconds count down. From 10 to 9 its last words close up, and the digit's room
 * goes to its end, so that the presses after it stay. It is not announced on every tick.
 */
export function CountdownText({
  sentence,
  seconds,
  wait,
}: {
  sentence: (seconds: number) => string;
  seconds: number;
  /** The wait being counted (its end). */
  wait: number;
}) {
  // The sentence around the kit's Countdown: the seconds tick inside it. Their place is asked for
  // with a number no sentence holds otherwise: the count of attempts beside them may read the same.
  const [before = "", after] = sentence(NaN).split("NaN");
  const [digits] = useState(() => String(seconds).length);
  const said = sentence(seconds);
  // Seconds ticking in their place have to read as the sentence does: a long wait names minutes.
  if (said !== `${before}${seconds}${after}`)
    return (
      <span data-retry-countdown="" aria-live="off">
        {said}
      </span>
    );
  const spare = digits - String(seconds).length;
  return (
    <span
      data-retry-countdown=""
      aria-live="off"
      style={spare > 0 ? { paddingInlineEnd: `${spare}ch` } : undefined}
    >
      {before}
      <Countdown to={wait} format={(ms) => String(Math.ceil(ms / 1000))} style={{ minWidth: 0 }} />
      {after}
    </span>
  );
}

/** What a retry row says and offers; the shape the machines account's `retryStatus` builds. */
export interface RetryRowProps {
  phase: "trying" | "waiting" | "gaveUp" | "cancelled" | "blocked";
  size?: "xs" | "sm";
  label: string;
  countdown?: (seconds: number) => string;
  nextAt?: number | null;
  reason?: string | null;
  retry?: RetryPress | null;
  secondary?: RetryPress | null;
  /** In a centred column: the sentence with its mark in the middle, the presses under it. */
  centered?: boolean;
  className?: string;
}

/** Where a retry stands: its mark, a sentence, the last failure, its presses. */
export function RetryRow({
  phase,
  label,
  countdown,
  nextAt = null,
  reason = null,
  retry = null,
  secondary = null,
  size = "xs",
  centered = false,
  className,
}: RetryRowProps) {
  const target = phase === "waiting" ? nextAt : null;
  const seconds = useCountdown(target);
  const counting = target !== null && seconds !== null && seconds > 0 && countdown !== undefined;
  const mark =
    phase === "trying" ? (
      <Spinner />
    ) : phase === "waiting" ? (
      <HourglassIcon className="text-warning-mark" />
    ) : phase === "cancelled" ? (
      <PauseIcon className="text-warning-mark" />
    ) : (
      <CircleXIcon className="text-destructive" />
    );
  // A Marker, the kit's one-line status note: the phase's mark, what it is doing, and its presses.
  return (
    <div
      data-retry-phase={phase}
      className={cn(
        "flex min-w-0 items-center",
        centered ? "flex-col gap-2" : "flex-wrap gap-x-3 gap-y-1",
        className,
      )}
    >
      <Marker
        role="status"
        className={cn("w-auto min-w-0", size === "sm" && "text-sm", centered && "max-w-full")}
      >
        <MarkerIcon>{mark}</MarkerIcon>
        <MarkerContent className="wrap-break-word">
          {counting ? (
            <CountdownText sentence={countdown} seconds={seconds} wait={target} />
          ) : (
            label
          )}
          {reason !== null && ` (${reason})`}
        </MarkerContent>
      </Marker>
      {(retry !== null || secondary !== null) && (
        <div className={cn("flex flex-wrap items-center gap-2", centered && "justify-center")}>
          <RetryPresses
            retry={retry}
            secondary={secondary}
            attemptKey={`${phase}:${nextAt ?? ""}`}
          />
        </div>
      )}
    </div>
  );
}
