/**
 * The transcript's own parts on the component kit: what the UI package used to draw for the
 * stream (the activity group and its rows, the one-line notices and their presses, the harness
 * notes, the retry and transfer rows, the "could not load" and cover layouts) composed from kit
 * pieces, so every file of the transcript draws from one place.
 *
 * The rows are the kit's Trace anatomy (AI SDK Elements'): a line with its mark, its words and
 * a short fact after them, that opens to an indented body ruled on its left. A work group is
 * such a line whose body holds its steps, each a line of the same kind (a Tool, a thinking
 * line), so the parent and its children read apart by the indent alone.
 *
 * Behaviour kept from the UI package's rows: a body is mounted only while it is open (Base UI's
 * Collapsible unmounts a closed panel), so mounting is the sign that the reader opened it; a
 * group can hold its rows' disclosure (`DisclosureControlContext`) and tell a row whether the
 * reader opened it or a policy did (`useDisclosureRequested`); a group's head stays pinned
 * against the transcript's scrollport while its body scrolls under it.
 */
import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  Button,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  Countdown,
  ElapsedTime,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  IconText,
  Image,
  ImageLightbox,
  ImageLightboxContent,
  ImageLightboxTrigger,
  Marker,
  MarkerContent,
  MarkerIcon,
  Progress,
  ProgressLabel,
  ProgressValue,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
  cn,
} from "@prismshadow/penguin-kit";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleSlashIcon,
  CircleStopIcon,
  CircleXIcon,
  FileTextIcon,
  HourglassIcon,
  PauseIcon,
  RotateCwIcon,
} from "lucide-react";
import type { ErrorReport } from "@prismshadow/penguin-web/internal";
import {
  openReport,
  S,
  humanizeDuration,
  humanizeDurationLive,
} from "@prismshadow/penguin-web/internal";

import { useSwapFade } from "../presence";
import { readRowDisclosure, useSessionUiContext, writeRowDisclosure } from "../session-ui-state";

// ---------------------------------------------------------------------------------------------
// Clocks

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

/** Whether `thresholdMs` has passed since `sinceMs`; false while there is no start. */
export function useElapsedPast(sinceMs: number | undefined, thresholdMs: number): boolean {
  const [reached, setReached] = useState(
    () => sinceMs !== undefined && Date.now() - sinceMs >= thresholdMs,
  );
  useEffect(() => {
    if (sinceMs === undefined) {
      setReached(false);
      return;
    }
    const remaining = thresholdMs - (Date.now() - sinceMs);
    if (remaining <= 0) {
      setReached(true);
      return;
    }
    setReached(false);
    const id = setTimeout(() => setReached(true), remaining);
    return () => clearTimeout(id);
  }, [sinceMs, thresholdMs]);
  return reached && sinceMs !== undefined;
}

/** A live clock from `sinceMs` on top of a settled `offsetMs`, in the app's duration words; "…" with no start. */
/** A duration slot: the live clock, a settled span, or nothing. */
export type RowDuration =
  { live: false; ms: number } | { live: true; sinceMs?: number; offsetMs?: number };

/**
 * A row's time on the kit's ElapsedTime, in the app's duration words: a live clock from the
 * work's own start (so a remount does not restart it), or a settled span.
 */
export function DurationText({ duration }: { duration: RowDuration | undefined }) {
  if (duration === undefined) return null;
  if (!duration.live) {
    return <ElapsedTime startTime={0} endTime={duration.ms} format={humanizeDuration} />;
  }
  return (
    <ElapsedTime
      {...(duration.sinceMs !== undefined ? { startTime: duration.sinceMs } : {})}
      offset={duration.offsetMs ?? 0}
      format={humanizeDurationLive}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Marks

/** The run states a transcript row shows. `exited`: done, but its command ended with an error code. */
export type RunState = "running" | "waiting" | "done" | "exited" | "failed" | "stopped" | "denied";

/**
 * A row's state as one Lucide mark: running is quiet (a muted spinner), a wait and a failure take
 * their status colour, a settled step recedes. `label` names it (its tooltip and accessible name);
 * without one it is decoration beside words that already say the state.
 */
export function RunMark({ state, label }: { state: RunState; label?: string | undefined }) {
  // A new state's mark (the spinner settling into a check) fades in over the old one's place.
  const markRef = useRef<HTMLSpanElement>(null);
  useSwapFade(markRef, state);
  const icon =
    state === "running" ? (
      <Spinner />
    ) : state === "waiting" ? (
      <HourglassIcon className="text-warning-mark" />
    ) : state === "failed" ? (
      <CircleXIcon className="text-destructive" />
    ) : state === "stopped" ? (
      <CircleStopIcon />
    ) : state === "denied" ? (
      <CircleSlashIcon />
    ) : state === "exited" ? (
      <CircleAlertIcon />
    ) : (
      <CircleCheckIcon />
    );
  if (label === undefined || label === "") return <TraceIcon ref={markRef}>{icon}</TraceIcon>;
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span role="img" aria-label={label} className="flex shrink-0 items-center" />}
      >
        <TraceIcon ref={markRef}>{icon}</TraceIcon>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------------------------
// Presses

/**
 * A press inside the conversation (Retry, Details, Stop retrying): a small pill, as the kit sets
 * every action inside a conversation. `busy` spins it while its own request is in flight; the
 * button keeps its width and the keyboard's focus meanwhile.
 */
export function LineAction({
  onClick,
  disabled = false,
  busy = false,
  tone = "default",
  children,
  ...rest
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** `quiet`: beside the line's own presses, one that only tells more. */
  tone?: "default" | "danger" | "quiet";
  children: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
  return (
    <Button
      type="button"
      size="xs"
      variant={tone === "quiet" ? "ghost" : "outline"}
      disabled={disabled || busy}
      focusableWhenDisabled={busy}
      onClick={onClick}
      className={cn(tone === "danger" && "text-destructive")}
      {...rest}
    >
      {busy ? <span className="opacity-0">{children}</span> : children}
      {busy && <Spinner className="absolute" />}
    </Button>
  );
}

/** 「Report issue」: opens the failure report (copy it, or file it on GitHub). */
export function ReportAction({
  report,
  onOpen,
}: {
  report: ErrorReport | (() => ErrorReport);
  onOpen?: () => void;
}) {
  return (
    <LineAction
      tone="danger"
      data-report-issue=""
      onClick={() => {
        openReport(typeof report === "function" ? report() : report);
        onOpen?.();
      }}
    >
      {S.report.action}
    </LineAction>
  );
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

/**
 * A retry's two presses ("Retry now" and "Stop retrying", or "Retry"). They belong to one
 * attempt: a press holds both until `attemptKey` changes, so a later attempt never inherits dead
 * controls, and a press that is refused (its promise rejects) can be made again.
 */
export function RetryPresses({
  retry = null,
  secondary = null,
  attemptKey,
}: {
  retry?: RetryPress | null;
  secondary?: RetryPress | null;
  attemptKey: string | number;
}) {
  const [press, setPress] = useState<{ which: string; pending: boolean; token: number } | null>(
    null,
  );
  const [seenKey, setSeenKey] = useState(attemptKey);
  const tokens = useRef(0);
  const current = seenKey === attemptKey ? press : null;
  if (seenKey !== attemptKey) {
    setSeenKey(attemptKey);
    setPress(null);
  }
  if (retry === null && secondary === null) return null;
  const pressOn = (which: string, action: RetryPress) => {
    if (current !== null) return;
    const token = ++tokens.current;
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
  const button = (which: string, action: RetryPress) => (
    <LineAction
      key={which}
      data-retry-action={which}
      disabled={action.disabled === true || current !== null}
      busy={action.busy === true || (current?.which === which && current.pending)}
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

// ---------------------------------------------------------------------------------------------
// One-line notices

/**
 * What the run leaves between turns when it did not end as asked. A stop the reader made is a
 * Marker, the kit's one-line note between messages. A failure (a model request that failed or is
 * retrying, a part of the conversation that could not be read) is an Alert in its own place, as
 * Degraded service has it: the mark and `title` (what failed, in a word or two) on one line with
 * the presses at its end, and one plain sentence (or none) under it. Without a title the sentence takes the
 * title's place beside the presses. A long sentence is clamped at three lines with Show more.
 */
export function NoticeLine({
  children,
  title,
  actions,
  tone = "error",
  className,
}: {
  children: ReactNode;
  /** What failed, in a word or two, beside the mark; the sentence then goes under it. */
  title?: ReactNode;
  actions?: ReactNode;
  /**
   * `neutral` for a stop the reader made; `warning` while it retries; `settled` for the record that
   * it did; `error` once it failed.
   */
  tone?: "neutral" | "warning" | "settled" | "error";
  className?: string;
}) {
  const words =
    typeof children === "string" ? (
      <ClampedText lines={3} className="min-w-0">
        <ClampedTextContent>{children}</ClampedTextContent>
        <ClampedTextTrigger />
      </ClampedText>
    ) : (
      children
    );
  const hasActions = actions !== undefined && actions !== null;
  if (tone === "neutral") {
    return (
      <div data-slot="notice-line" className={cn("flex flex-wrap items-center gap-2", className)}>
        <Marker className="w-auto min-w-0">
          <MarkerIcon>
            <CircleStopIcon />
          </MarkerIcon>
          <MarkerContent className="wrap-break-word">{words}</MarkerContent>
        </Marker>
        {hasActions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    );
  }
  return (
    <Alert
      data-slot="notice-line"
      variant={tone === "error" ? "destructive" : tone === "warning" ? "warning" : "default"}
      role={tone === "error" ? "alert" : "status"}
      className={className}
    >
      {tone === "error" ? <CircleAlertIcon /> : tone === "warning" ? <Spinner /> : <RotateCwIcon />}
      {title !== undefined ? (
        <>
          <AlertTitle>{title}</AlertTitle>
          {words !== null && (
            <AlertDescription className="wrap-break-word">{words}</AlertDescription>
          )}
        </>
      ) : (
        // No title: the sentence stands on the mark's line, in the title's column.
        <AlertTitle className="font-normal text-muted-foreground">{words}</AlertTitle>
      )}
      {hasActions && (
        <AlertAction className="flex flex-wrap justify-end gap-2">{actions}</AlertAction>
      )}
    </Alert>
  );
}

/**
 * A sentence whose seconds count down ("Retrying in 12s"). From 10 to 9 its last words close up:
 * room kept beside the figure would read as a hole. The digit's room goes to the sentence's end
 * instead, so the presses after it do not move. It is not announced on every tick.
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

/**
 * Where a retry stands, in one sentence after its mark (a spinner while an attempt runs, the
 * hourglass while it waits — counting down to the next — a cross once it gave up), the last
 * failure after it, and its presses.
 */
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

/**
 * How far a read has come over: where from (the sentence), the amount against the whole, and a
 * thin bar (indeterminate while the whole is unknown). An optional mark leads the sentence.
 */
export function TransferLine({
  label,
  amount = null,
  value,
  max,
  size = "xs",
  mark,
  className,
}: {
  label: string;
  amount?: string | null;
  value?: number;
  max?: number;
  size?: "xs" | "sm";
  mark?: ReactNode;
  className?: string;
}) {
  const known = value !== undefined && max !== undefined && max > 0;
  return (
    <Progress
      data-transfer=""
      value={known ? Math.min(value, max) : null}
      {...(known ? { max } : {})}
      className={cn(
        "w-full max-w-sm gap-x-3 gap-y-1.5",
        size === "sm" ? "text-sm" : "text-xs",
        className,
      )}
    >
      <ProgressLabel className="min-w-0 font-normal text-muted-foreground">
        <IconText icon={mark} className="gap-1.5 wrap-break-word">
          {label}
        </IconText>
      </ProgressLabel>
      {amount !== null && (
        <ProgressValue className="whitespace-pre text-muted-foreground">
          {() => amount}
        </ProgressValue>
      )}
    </Progress>
  );
}

// ---------------------------------------------------------------------------------------------
// Harness notes

/**
 * Something the harness did or injected, folded into one line between messages (a schedule, a
 * skill, a trigger, a handoff): a fixed phrase, the names it is about after it in the ink, any
 * trailing facts muted. `facts` stand a wider space apart, each kept whole when the line wraps;
 * `trailing` is a value at the line's end, under the facts when they fill the line. With `labelHidden` the phrase
 * is the mark's accessible name only, for a note whose facts already say what it is. With
 * `action` the line is a button that leads somewhere.
 */
export function HarnessNote({
  icon,
  label,
  labelHidden = false,
  subject,
  truncate = false,
  tag,
  code,
  facts = [],
  meta = [],
  trailing,
  end,
  action,
  className,
}: {
  icon?: ReactNode;
  /** A value of its own after the facts (a budget): the last fact, kept whole, flowing with them. */
  trailing?: ReactNode;
  label: string;
  labelHidden?: boolean;
  /** Facts after the subject, a wider space apart and each kept whole. */
  facts?: readonly (string | null | undefined)[];
  subject?: string | undefined;
  truncate?: boolean;
  tag?: ReactNode;
  code?: string | undefined;
  meta?: readonly (string | null | undefined)[];
  end?: ReactNode;
  action?: { onClick: () => void; hint?: string; name?: string };
  className?: string;
}) {
  const said = facts.filter((fact): fact is string => !!fact);
  const hasTrailing = trailing !== undefined && trailing !== null;
  // A note with facts may wrap (a phone): its mark then stays on the first line.
  const parts = (
    <>
      {icon !== undefined && (
        <MarkerIcon className={said.length > 0 ? "mt-0.5 self-start" : undefined}>
          {icon}
        </MarkerIcon>
      )}
      {/* A truncated subject starts at 6rem and grows into the line; where the facts after it
          would squeeze it below that (a phone), they wrap to a line of their own. */}
      <MarkerContent
        className={cn(
          "flex min-w-0 flex-1 flex-wrap items-center",
          said.length > 0 ? "gap-x-3" : "gap-x-1.5",
        )}
      >
        <span className={labelHidden ? "sr-only" : "shrink-0"}>{label}</span>
        {subject !== undefined &&
          (truncate ? (
            <Tooltip>
              <TooltipTrigger
                render={<span className="min-w-24 grow basis-24 truncate text-foreground" />}
              >
                {subject}
              </TooltipTrigger>
              <TooltipContent className="max-w-md wrap-anywhere">{subject}</TooltipContent>
            </Tooltip>
          ) : (
            <span className="text-foreground">{subject}</span>
          ))}
        {tag}
        {code !== undefined && <code className="font-mono text-xs text-foreground">{code}</code>}
        {said.map((fact, i) => (
          <Fragment key={`fact-${i}`}>
            <span className="whitespace-nowrap">{fact}</span>
          </Fragment>
        ))}
        {meta.map((fact, i) =>
          fact ? (
            <span key={i} className="shrink-0 whitespace-nowrap">
              {fact}
            </span>
          ) : null,
        )}
        {hasTrailing && (
          // The last fact, never pushed to the far edge: one left-aligned flow at every width,
          // wrapping as text from the subject's column.
          <span className="shrink-0 whitespace-nowrap tabular-nums">{trailing}</span>
        )}
      </MarkerContent>
      {end}
    </>
  );
  if (action === undefined) {
    return (
      <Marker data-slot="harness-note" className={cn("my-2", className)}>
        {parts}
      </Marker>
    );
  }
  const button = (
    <Marker
      data-slot="harness-note"
      render={<button type="button" aria-label={action.name} onClick={action.onClick} />}
      className={cn("my-2 hover:text-foreground", className)}
    >
      {parts}
    </Marker>
  );
  if (action.hint === undefined) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{action.hint}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------------------------
// Disclosure

/** A list that holds its rows' disclosure: whether the row is open, and whether the reader asked. */
export interface DisclosureControl {
  open: boolean;
  /** The reader opened it (not a display mode or a search): a folded value may be fetched. */
  requested: boolean;
  toggle: () => void;
}

export const DisclosureControlContext = createContext<DisclosureControl | null>(null);
const DisclosureRequested = createContext(true);

/** Whether the row this sits in was opened by the reader (true outside any holding list). */
export function useDisclosureRequested(): boolean {
  return useContext(DisclosureRequested);
}

/**
 * A row's open state: the holding list's when one holds it, else its own. Collapsing a row
 * whose head is pinned lands the view back on the row.
 */
function useRowOpen(defaultOpen: boolean, persistKey?: string) {
  const control = useContext(DisclosureControlContext);
  const uiCtx = useSessionUiContext();
  const [local, setLocal] = useState(
    () => (control === null ? readRowDisclosure(uiCtx, persistKey) : undefined) ?? defaultOpen,
  );
  const open = control?.open ?? local;
  return {
    open,
    requested: control?.requested ?? true,
    setOpen: (next: boolean) => {
      if (next === open) return;
      if (control) control.toggle();
      else {
        setLocal(next);
        writeRowDisclosure(uiCtx, persistKey, next);
      }
    },
  };
}

/**
 * One line of the agent's work or of a harness event (a thinking step, an MCP server, a
 * compaction's hand-over) in the kit's row anatomy: its mark, its words, what it is about after
 * them (`description`, the part that gives way) and its figures at the row's end (`meta`: a
 * duration, a count), opening to an indented body. With no body it is the same line, held still.
 */
export function ActivityRow({
  mark,
  title,
  titleClassName,
  description,
  meta,
  status,
  defaultOpen = false,
  persistKey,
  children,
}: {
  mark: ReactNode;
  title: ReactNode;
  titleClassName?: string;
  /** What the row is about, after its title: words that may be cut. */
  description?: ReactNode;
  /** The row's figures (its duration, a count): at the row's end, in the list's one column. */
  meta?: ReactNode;
  /** The line's state for the kit: `running` shimmers the title, `error` turns the mark. */
  status?: "running" | "error";
  defaultOpen?: boolean;
  persistKey?: string;
  children?: ReactNode;
}) {
  const row = useRowOpen(defaultOpen, persistKey);
  const line = (
    <TraceLine {...(status !== undefined ? { status } : {})}>
      {mark}
      <TraceTitle className={titleClassName}>{title}</TraceTitle>
      {description !== undefined && description !== null && description !== false && (
        <TraceTarget>{description}</TraceTarget>
      )}
      {meta !== undefined && meta !== null && meta !== false && <TraceMeta>{meta}</TraceMeta>}
    </TraceLine>
  );
  if (children === undefined || children === null) {
    return <div data-slot="activity-row">{line}</div>;
  }
  return (
    <TraceCollapsible
      data-slot="activity-row"
      open={row.open}
      onOpenChange={(open) => row.setOpen(open)}
    >
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <DisclosureControlContext.Provider value={null}>
          <DisclosureRequested.Provider value={row.requested}>
            {children}
          </DisclosureRequested.Provider>
        </DisclosureControlContext.Provider>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** The provider a holding list wraps each of its rows in. */
export function HeldRow({
  control,
  children,
}: {
  control: DisclosureControl;
  children: ReactNode;
}) {
  return (
    <DisclosureControlContext.Provider value={control}>
      {children}
    </DisclosureControlContext.Provider>
  );
}

/** The requested flag for a body a component mounts itself (a Tool's content). */
export function RequestedScope({
  requested,
  children,
}: {
  requested: boolean;
  children: ReactNode;
}) {
  return (
    <DisclosureControlContext.Provider value={null}>
      <DisclosureRequested.Provider value={requested}>{children}</DisclosureRequested.Provider>
    </DisclosureControlContext.Provider>
  );
}

/** A row's open state for a component with its own collapsible (a Tool): the list's or its own. */
export { useRowOpen };

// ---------------------------------------------------------------------------------------------
// Whole-pane states

/**
 * The transcript's column: the padding on its scroller, and the centred measure inside. What
 * stands in for the messages takes both, so that it stands where they will.
 */
export const TRANSCRIPT_SIDES = "px-4 md:px-6";
export const TRANSCRIPT_COLUMN = "mx-auto max-w-3xl pt-4";

/**
 * A pane-filling state in place of the transcript (could not load, archived, out of reach): a
 * mark, a title, the reason under it, then what can be done.
 */
export function PaneState({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex h-full overflow-y-auto px-4", className)}>
      {/* Centred by its margins: the box can get as low as its room, and what is taller than the
          room starts at the top of it instead of being cut there. */}
      <Empty className="m-auto max-w-md">
        <EmptyHeader>
          {icon !== undefined && <EmptyMedia variant="icon">{icon}</EmptyMedia>}
          <EmptyTitle className="wrap-break-word">{title}</EmptyTitle>
          {description !== undefined && description !== null && (
            <EmptyDescription className="wrap-break-word">{description}</EmptyDescription>
          )}
        </EmptyHeader>
        {children !== undefined && children !== null && <EmptyContent>{children}</EmptyContent>}
      </Empty>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// What a message carried

/**
 * An image a message carried, as a tile that opens larger: `md` above a prompt's text, `sm` in a
 * steer's chip. A picture that does not load says so in its frame (the kit's Image).
 */
export function ImageTile({ src, alt, size }: { src: string; alt: string; size: "sm" | "md" }) {
  return (
    <ImageLightbox>
      <ImageLightboxTrigger render={<button type="button" className="block shrink-0" />}>
        <Image
          src={src}
          alt={alt}
          loading="lazy"
          variant="outline"
          className={size === "md" ? "h-36 w-48 max-w-full" : "size-14"}
        />
      </ImageLightboxTrigger>
      <ImageLightboxContent src={src} alt={alt} />
    </ImageLightbox>
  );
}

/** A file a message carried, named by its file name, its extension after it. */
export function FileTile({ name }: { name: string }) {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toUpperCase() : "";
  return (
    <Attachment size="sm" className="w-56 max-w-full">
      <AttachmentMedia>
        <FileTextIcon />
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{name}</AttachmentTitle>
        {ext !== "" && <AttachmentDescription>{ext}</AttachmentDescription>}
      </AttachmentContent>
    </Attachment>
  );
}

// ---------------------------------------------------------------------------------------------
// Covers

/**
 * What stands over a pane that cannot be used while its machine is away: what is happening in
 * one line, the live status and its presses under it, and a muted note.
 */
export function AwayCover({
  title,
  status,
  note,
}: {
  title: string;
  status?: ReactNode;
  note?: string | null;
}) {
  // The kit's Empty at its quiet size: what is away, then what can be done about it.
  return (
    <Empty className="gap-3 p-4">
      <EmptyHeader>
        <EmptyTitle className="text-sm wrap-break-word">{title}</EmptyTitle>
        {note !== undefined && note !== null && (
          <EmptyDescription className="text-xs wrap-break-word">{note}</EmptyDescription>
        )}
      </EmptyHeader>
      {status !== undefined && status !== null && <EmptyContent>{status}</EmptyContent>}
    </Empty>
  );
}
