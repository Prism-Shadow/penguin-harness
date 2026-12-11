/**
 * A machine's card on the Machines page, on the kit: one band of "info | middle | quick buttons",
 * and what each part says from the server's record and the machine's job:
 *
 * - the info column: the alias beside its state badge (a word, never a bare dot) — this server's
 *   tag and the update badge beside them when they apply — the server root, and a line of stats,
 *   each an icon and a value (how this server reaches the machine, the build it carries, the port
 *   its server answers on, when it was last checked). The title is the card's main button and
 *   opens the Machine dialog; a click anywhere else on the body opens it too (lib/card-open.ts),
 *   while the buttons on the card act on their own;
 * - the state badge: the reading's state (machines-view.ts `readMachine`), its word, and the
 *   reason behind it — a failure's own words, ssh's diagnostic, the line a job is on — on the
 *   badge's hover and in its accessible name; this server's own entry is simply running;
 * - the middle: the job's progress bar while a job for the machine is queued or running, else the
 *   retry row while the server brings the machine back or stopped trying (retry-row.tsx), else why
 *   Use waits, in one muted line;
 * - the buttons: Sync config (an icon, first, so the buttons after it line up across cards
 *   whether or not it is there), Use, Settings, and Delete as a bare icon. This server's own card
 *   keeps Use and Settings; its Delete is a placeholder that cannot be pressed, saying why on its
 *   hint.
 */
import type { MachineInfo, MachineJob } from "@prismshadow/penguin-library-machine/contract";
import {
  Badge,
  Button,
  Card,
  CardContent,
  StagedProgress,
  StagedProgressStage,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  cn,
} from "@prismshadow/penguin-kit";
import {
  ClockIcon,
  HardDriveIcon,
  HouseIcon,
  InfoIcon,
  MessageSquarePlusIcon,
  NetworkIcon,
  ServerIcon,
  SettingsIcon,
  TerminalIcon,
  Trash2Icon,
  UploadIcon,
  type LucideIcon,
} from "lucide-react";
import { S, cardBodyClick, formatRelativeShort } from "@prismshadow/penguin-web/internal";
import type { Tone } from "@prismshadow/penguin-web/internal";
import {
  canSyncConfig,
  canUse,
  isPhase,
  outOfDate,
  readMachine,
  readingTone,
  retryReading,
  stepLabel,
  useWaitsBecause,
  type MachineReading,
  type MachineState,
  type RetryReading,
} from "./machines-view";
import { RetryRow, type RetryRowProps } from "./retry-row";

/**
 * The reason a machine's state gives beside its word, when it has one: the far side's own words,
 * after the step a failure stopped at, by the name the interface gives it.
 */
export function reasonText(reading: MachineReading): string | null {
  switch (reading.kind) {
    case "failed":
      return `${S.machines.failedAt(stepLabel(reading.step))} ${reading.message}`;
    case "unreachable":
      return reading.detail;
    case "working":
      return reading.step;
    case "reconnecting":
      return reading.attempts === 0
        ? null
        : S.machines.retry.failed(reading.attempts, reading.maxAttempts);
    case "reconnectFailed":
    case "reconnectStopped":
      return reading.message;
    case "restartNeeded":
      return S.machines.restartNeededReason;
    default:
      return null;
  }
}

/** What a machine's state mark shows: its word, the reason behind it, and its tone. */
export interface MachineMark {
  state: MachineState;
  /** The state's word alone, as the badge shows it. */
  word: string;
  /** What stands behind the word; null when the word says it all. */
  reason: string | null;
  /** The word with the reason beside it — the badge's whole accessible name. */
  label: string;
  tone: Tone;
  /** A job is queued or running for it. */
  moving: boolean;
}

/** A machine's mark; `reading` is null for this server's own entry, which is simply serving. */
export function machineMark(reading: MachineReading | null): MachineMark {
  const word = reading === null ? S.machines.state.serving : S.machines.state[reading.kind];
  const reason = reading === null ? null : reasonText(reading);
  return {
    state: reading === null ? "serving" : reading.kind,
    word,
    reason,
    // A failure's reason already begins by saying it failed.
    label: reason === null ? word : reading?.kind === "failed" ? reason : `${word} · ${reason}`,
    tone: reading === null ? "link" : readingTone(reading),
    moving: reading !== null && (reading.kind === "queued" || reading.kind === "working"),
  };
}

type BadgeVariant = "secondary" | "outline" | "warning" | "destructive";

/**
 * The badge a state wears, by meaning: running and work under way are quiet (in contact, not a
 * verdict); what waits on someone or something takes the warning hue, a failure the destructive
 * one; a state that should recede is outlined. The word always says the state.
 */
export const STATE_BADGE: Readonly<Record<MachineState, BadgeVariant>> = {
  serving: "secondary",
  ready: "secondary",
  queued: "secondary",
  working: "secondary",
  reconnecting: "secondary",
  // A person stopped the automatic attempts: it waits on their Retry, not on time.
  reconnectStopped: "warning",
  // The automatic attempts ran out, or ssh refused in a way no retry mends: a failure.
  reconnectFailed: "destructive",
  failed: "destructive",
  signInRefused: "destructive",
  installedOnly: "outline",
  behind: "warning",
  // Its server answers and its live updates do not arrive until a person restarts it.
  restartNeeded: "warning",
  notConnected: "warning",
  unreachable: "warning",
  stopped: "warning",
  notInstalled: "warning",
  unknown: "outline",
};

/**
 * A machine's state as one badge: its word on screen, the reason on hover (a kit tooltip) and in
 * the badge's accessible name.
 */
export function MachineStateBadge({
  state,
  word,
  reason,
}: {
  state: MachineState;
  word: string;
  reason: string | null;
}) {
  const badge = (
    <Badge variant={STATE_BADGE[state]}>
      <span data-machine-state={state}>
        {word}
        {reason !== null && <span className="sr-only">{` · ${reason}`}</span>}
      </span>
    </Badge>
  );
  if (reason === null) return badge;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{badge}</TooltipTrigger>
      <TooltipContent className="whitespace-pre-line">{reason}</TooltipContent>
    </Tooltip>
  );
}

/** A job is still to come or under way. */
export const jobMoving = (job: MachineJob | null): boolean =>
  job !== null && (job.queued || job.running);

/** A job's progress: where it stands among its own steps, and what it is doing in words. */
export interface JobProgress {
  /** The number of steps. */
  steps: number;
  /** The index of the step under way; `steps` once all are done. */
  at: number;
  status: "running" | "waiting" | "stopped";
  /** What the job is doing ("Installing the program", "Queued"), or where a finished one ended. */
  caption: string;
  running: boolean;
}

export function jobProgress(job: MachineJob): JobProgress {
  const step = job.phase === null ? -1 : job.steps.indexOf(job.phase);
  const phase = step >= 0 ? job.steps[step] : undefined;
  const result = job.result;
  const failed = !job.queued && !job.running && result !== null && !result.ok;
  const caption = job.queued
    ? S.machines.queued
    : job.running
      ? phase !== undefined && isPhase(phase)
        ? S.machines.phase[phase]
        : S.machines.working
      : result !== null && !result.ok
        ? S.machines.failedAt(stepLabel(result.step))
        : S.machines.detail.lastJobDone;
  const at = job.queued ? 0 : failed || job.running ? Math.max(step, 0) : job.steps.length;
  return {
    steps: job.steps.length,
    at,
    status: job.queued ? "waiting" : failed ? "stopped" : "running",
    caption,
    running: job.running,
  };
}

/** The job's progress as one staged bar, one segment per step, its caption under it. */
export function JobBar({ job, className }: { job: MachineJob; className?: string }) {
  const progress = jobProgress(job);
  return (
    <div className={className}>
      <StagedProgress
        value={progress.at}
        status={progress.status}
        aria-label={progress.caption}
        aria-valuetext={progress.caption}
      >
        {job.steps.map((step) => (
          <StagedProgressStage key={step} />
        ))}
      </StagedProgress>
      <p
        className={cn(
          "mt-1 truncate text-xs",
          progress.running ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {progress.caption}
      </p>
    </div>
  );
}

/**
 * The retry row for a machine's retry reading: its sentence and countdown in the reader's words,
 * and the presses on offer — "Retry now" and "Stop retrying" while the streak runs, "Retry" after
 * it stopped. `reason` replaces the reading's own (the dialog says the last failure in full under
 * the row, so its row says none). A conversation on the machine draws the same row.
 */
export function retryStatus(
  view: RetryReading,
  {
    onRetry,
    onStop,
    held,
    size = "xs",
    reason = view.reason,
  }: {
    /** Retries now; a promise that rejects says the server refused, so the press can be made again. */
    onRetry: () => unknown;
    /** Stops retrying; a promise that rejects lets the press be made again. */
    onStop: () => unknown;
    /** Something else is in flight or moving on the machine: the presses are not taken. */
    held: boolean;
    size?: "xs" | "sm";
    reason?: string | null;
  },
): RetryRowProps & { label: string; size: "xs" | "sm" } {
  const r = S.machines.retry;
  const { offers } = view;
  return {
    phase: view.phase,
    label: view.label,
    ...(view.countdown === null ? {} : { countdown: view.countdown }),
    reason,
    nextAt: view.nextAtMs,
    retry:
      offers.retryNow || offers.retry
        ? { label: offers.retryNow ? r.retryNow : r.retry, onClick: onRetry, disabled: held }
        : null,
    secondary: offers.stop ? { label: r.stop, onClick: onStop, disabled: held } : null,
    size,
  };
}

export interface MachineCardProps {
  machine: MachineInfo;
  /** The machine's job: queued, running, or its last finished one. */
  job: MachineJob | null;
  imageVersion: string | null;
  locale: "zh" | "en";
  /** A request from this page is in flight: the buttons wait for it. */
  busy: boolean;
  /** Opens the Machine dialog. */
  onOpen: () => void;
  /** Starts a new conversation in the machine's temporary workspace. */
  onUse: () => void;
  /** Hands the machine this Project's config now (a job). */
  onSyncConfig: () => void;
  /** Asks to take the machine off this Project (the page confirms first). */
  onDelete: () => void;
  /**
   * Retries bringing the machine back now. Rejects when the server refused (the page says why),
   * which lets the press be made again.
   */
  onRetry: () => Promise<void>;
  /** Stops the server bringing the machine back. Rejects when the request did not go through. */
  onStopRetry: () => Promise<void>;
}

/** One stat on the card's third line: an icon and a value. The dialog says what each one means. */
interface CardFact {
  icon: LucideIcon;
  value: string;
}

/** The card's stats: how the machine is reached, its build, its server's port, the last check. */
function cardFacts(machine: MachineInfo, locale: "zh" | "en"): CardFact[] {
  const card = S.machines.card;
  const status = machine.status;
  const port = status?.state === "running" ? (status.port ?? null) : null;
  const facts: CardFact[] = [
    machine.local ? { icon: HouseIcon, value: card.local } : { icon: TerminalIcon, value: card.ssh },
  ];
  if (machine.installed !== null) {
    facts.push({ icon: HardDriveIcon, value: `v${machine.installed.version}` });
  }
  if (port !== null) facts.push({ icon: NetworkIcon, value: String(port) });
  if (status !== null) {
    facts.push({ icon: ClockIcon, value: formatRelativeShort(status.checkedAt, locale) });
  }
  return facts;
}

export function MachineCard({
  machine,
  job,
  imageVersion,
  locale,
  busy,
  onOpen,
  onUse,
  onSyncConfig,
  onDelete,
  onRetry,
  onStopRetry,
}: MachineCardProps) {
  const reading = machine.local ? null : readMachine(machine, job, imageVersion);
  const mark = machineMark(reading);
  const moving = !machine.local && jobMoving(job);
  const retry = reading === null || moving ? null : retryReading(reading, machine.alias);
  const waits = useWaitsBecause(machine, job, reading);
  const card = S.machines.card;
  const update = !moving && outOfDate(machine, imageVersion);
  const sync = canSyncConfig(machine, imageVersion);
  const middle = moving && job !== null ? "progress" : retry !== null ? "retry" : waits !== null ? "waits" : null;
  return (
    <Card
      data-machine={machine.id}
      onClick={cardBodyClick(onOpen)}
      className="cursor-pointer transition-colors hover:bg-muted/40"
    >
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-56 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {/* Wraps rather than squeezes: on a phone the badges go under the name. */}
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={onOpen}
              className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ServerIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 text-base font-semibold break-all">{machine.alias}</span>
              </span>
              {machine.local && <Badge variant="outline">{S.machines.localTitle}</Badge>}
              <MachineStateBadge state={mark.state} word={mark.word} reason={mark.reason} />
            </button>
            {/* Another build than this server's: the badge says so and opens the dialog, where
                the update is. Not while a job is already on its way. */}
            {update && (
              <Badge
                variant="warning"
                data-action="update-needed"
                render={<button type="button" onClick={onOpen} />}
                className="cursor-pointer"
              >
                {card.updateNeeded}
              </Badge>
            )}
          </div>
          <p className="mt-1.5 min-h-4 font-mono text-xs text-muted-foreground">
            <Truncate position="middle">{machine.root}</Truncate>
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {cardFacts(machine, locale).map((fact) => (
              <span key={`${fact.value}`} className="inline-flex shrink-0 items-center gap-1">
                <fact.icon aria-hidden="true" className="size-3.5" />
                {fact.value}
              </span>
            ))}
          </div>
        </div>

        {/* The middle: the job's progress while one moves, else the retry row while the machine
            is brought back, else why Use waits — and on a narrow screen nothing, taking no line,
            when there is none of them. */}
        <div
          className={cn(
            "shrink-0",
            middle === "retry" ? "w-64 max-w-full" : "w-44",
            middle === null && "hidden md:block",
          )}
        >
          {middle === "progress" && job !== null ? (
            <JobBar job={job} />
          ) : middle === "retry" && retry !== null ? (
            <RetryRow {...retryStatus(retry, { onRetry, onStop: onStopRetry, held: busy })} />
          ) : (
            middle === "waits" && (
              <p data-use-waits="" className="flex items-start gap-1.5 text-xs text-muted-foreground">
                <InfoIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{waits}</span>
              </p>
            )
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {sync && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon-sm"
                    data-action="sync-config"
                    aria-label={card.syncConfig}
                    disabled={busy || moving}
                    onClick={onSyncConfig}
                  />
                }
              >
                <UploadIcon />
              </TooltipTrigger>
              <TooltipContent>{card.syncConfig}</TooltipContent>
            </Tooltip>
          )}
          <Button
            size="sm"
            data-action="use"
            disabled={busy || !canUse(machine, job)}
            onClick={onUse}
          >
            <MessageSquarePlusIcon />
            {card.use}
          </Button>
          <Button size="sm" variant="outline" data-action="settings" onClick={onOpen}>
            <SettingsIcon />
            {card.settings}
          </Button>
          {machine.local ? (
            // This server cannot be taken off its own page: a placeholder in the delete button's
            // box, so every card's buttons line up, saying why on its hint.
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    role="img"
                    aria-label={card.localUndeletable}
                    className="inline-flex size-7 cursor-not-allowed items-center justify-center text-muted-foreground/50"
                  />
                }
              >
                <Trash2Icon className="size-4" />
              </TooltipTrigger>
              <TooltipContent>{card.localUndeletable}</TooltipContent>
            </Tooltip>
          ) : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    data-action="delete"
                    aria-label={card.delete}
                    disabled={busy || moving}
                    onClick={onDelete}
                    className="text-destructive hover:text-destructive"
                  />
                }
              >
                <Trash2Icon />
              </TooltipTrigger>
              <TooltipContent>{card.delete}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
