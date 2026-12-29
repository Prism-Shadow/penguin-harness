/**
 * The lines a transcript is made of, from the kit's parts: a step and a group of them, a notice
 * with its presses, a note of the harness, a transfer, and what stands in for the messages. A step
 * is a line that opens to an indented body, which is mounted only while it is open. A list of steps
 * can keep their open states.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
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

/** A settled span, or a clock from `sinceMs` on, on top of `offsetMs`; without a start, an ellipsis. */
export type RowDuration =
  { live: false; ms: number } | { live: true; sinceMs?: number; offsetMs?: number };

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

/** A row's state as a mark. Without a `label` it is decoration beside words that say the same. */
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
 * A press in the conversation. `busy` spins it in its own width and keeps the keyboard's focus on
 * it.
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

// ---------------------------------------------------------------------------------------------
// One-line notices

/**
 * What a run leaves when it did not end as asked: a stop of the reader's is a note between
 * messages; a failure is an alert with what failed (`title`), a sentence and its presses. A long
 * sentence has Show more.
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
   * `neutral`: the reader stopped it. `warning`: it is tried again. `settled`: it was, and worked.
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

/** How far a read has come over: the amount of the whole, and a bar. */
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
 * What the harness did, in one line between messages: a phrase, the names it is about, and `facts`
 * apart from each other, each kept whole. With `labelHidden` the facts say what it is, and the
 * phrase is the mark's name.
 */
export function HarnessNote({
  icon,
  label,
  labelHidden = false,
  subject,
  truncate = false,
  facts = [],
  meta,
  trailing,
  end,
  action,
  className,
}: {
  icon: ReactNode;
  label: string;
  labelHidden?: boolean;
  subject?: string | undefined;
  truncate?: boolean;
  /** After the subject, a wider space apart, each kept whole. */
  facts?: readonly string[];
  /** The last fact, a figure. */
  trailing?: string | undefined;
  /** A figure close after the subject, in a note without facts. */
  meta?: string;
  end?: ReactNode;
  action?: { onClick: () => void; hint?: string; name?: string };
  className?: string;
}) {
  // A note with facts may wrap (a phone): its mark then stays on the first line.
  const parts = (
    <>
      <MarkerIcon className={facts.length > 0 ? "mt-0.5 self-start" : undefined}>{icon}</MarkerIcon>
      {/* A truncated subject starts at 6rem and grows into the line; where the facts after it
          would squeeze it below that (a phone), they wrap to a line of their own. */}
      <MarkerContent
        className={cn(
          "flex min-w-0 flex-1 flex-wrap items-center",
          facts.length > 0 ? "gap-x-3" : "gap-x-1.5",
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
        {facts.map((fact, i) => (
          <span key={i} className="whitespace-nowrap">
            {fact}
          </span>
        ))}
        {meta !== undefined && <span className="shrink-0 whitespace-nowrap">{meta}</span>}
        {trailing !== undefined && (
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
 * A row's open state, its list's when that holds one. Closing a row whose head is pinned puts the
 * view back on it.
 */
export function useRowOpen(defaultOpen: boolean, persistKey?: string) {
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
 * One line of work: its mark, its words, what it is about (`description`, which gives way) and its
 * figures at the end.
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
        <RequestedScope requested={row.requested}>{children}</RequestedScope>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** Around a row's body: whether the reader asked for it, and no list's hold on what is in it. */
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

// ---------------------------------------------------------------------------------------------
// Whole-pane states

/**
 * The transcript's column: the padding of what scrolls, and the measure in it. What stands in for
 * the messages takes both.
 */
export const TRANSCRIPT_SIDES = "px-4 md:px-6";
export const TRANSCRIPT_COLUMN = "mx-auto max-w-3xl pt-4";

/** A state in place of the transcript: a mark, a title, the reason, and what can be done. */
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

/** An image of a message, that opens larger. One that doesn't load says so in its frame. */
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

/** Over a pane that can't be used while its machine is away. */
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
