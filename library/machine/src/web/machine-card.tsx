/**
 * A machine's row on the Machines page: a kit `Item` in the page's `ItemGroup`, as the kit's
 * Section and Item pages list machines.
 *
 * - `ItemMedia`: the server icon. `ItemTitle`: the alias, this server's "local" tag, the state as
 *   a kit `Status` (a dot and a word, the Status pattern's list form): running quiet, colour only
 *   where the machine needs someone; and an "Update needed" badge while it carries another build.
 *   The order is the same on every row: name, state, badges.
 * - `ItemDescription`: the facts on a kit `MetaLine` — how this server reaches the machine, the
 *   build it carries, the port its server answers on — and its data directory under them.
 * - `ItemActions`: Use (start a conversation there), Settings (the Machine sheet), and a "More
 *   actions" menu with Sync config and Delete when the machine has them. This server's own row
 *   has no menu (it is never deleted, and syncs nothing to itself) and keeps the menu's slot
 *   empty, so the buttons share one column down the list.
 * - `ItemFooter`, when there is something to say: the job's `StagedProgress` while one is queued
 *   or running; else the retry status while the server brings the machine back (retry-row.tsx);
 *   else what stands behind the state, and why Use waits, as muted lines.
 *
 * A click on the row's body opens the Machine sheet too (lib/card-open.ts); the controls in it act
 * on their own.
 */
import type { MachineInfo, MachineJob } from "@prismshadow/penguin-library-machine/contract";
import {
  Badge,
  Button,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemFooter,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  StagedProgress,
  StagedProgressStage,
  Status,
  Truncate,
  CopyButton,
  cn,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import {
  InfoIcon,
  MessageSquarePlusIcon,
  ServerIcon,
  SettingsIcon,
  UploadIcon,
  CopyIcon,
} from "lucide-react";
import {
  S,
  cardBodyClick,
  MENU_KEY,
  ThingMenu,
  ThingMenuButton,
  writeClipboard,
  type RowActionItem,
  deleteEntry,
} from "@prismshadow/penguin-web/internal";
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

/**
 * The kit status each machine state shows, by the Status pattern: work that runs or comes back is
 * `running` (its dot the only motion); a machine in contact is `success` here but is drawn quiet
 * (its word alone, see `MachineStatus`), since it needs nothing from anyone; what waits on someone or
 * something is `warning`; a failure is `error`; a server that is off, or a person's own stop, is
 * `stopped`; what is merely not set up yet is `idle`. The word always says the state.
 */
export const STATE_STATUS: Readonly<Record<MachineState, RunStatus>> = {
  serving: "success",
  ready: "success",
  queued: "idle",
  working: "running",
  reconnecting: "running",
  reconnectStopped: "stopped",
  reconnectFailed: "error",
  failed: "error",
  signInRefused: "error",
  installedOnly: "idle",
  behind: "warning",
  restartNeeded: "warning",
  notConnected: "idle",
  unreachable: "warning",
  stopped: "stopped",
  notInstalled: "idle",
  unknown: "idle",
};

/**
 * A machine's state as a kit `Status`: a dot in a list (`dot`), the icon on the Machine sheet.
 * `data-machine-state` names the state for whatever reads the markup.
 */
export function MachineStatus({
  state,
  word,
  variant = "dot",
  className,
}: {
  state: MachineState;
  word: string;
  variant?: "dot" | "icon";
  className?: string;
}) {
  // A machine in contact asks nothing of anyone: its word alone, in the line's ink, with no
  // coloured mark. Colour is kept for what waits, fails or is off.
  if (QUIET_STATES.has(state)) {
    return (
      <span
        data-slot="status"
        data-machine-state={state}
        className={cn("text-muted-foreground", className)}
      >
        {word}
      </span>
    );
  }
  return (
    <Status
      status={STATE_STATUS[state]}
      variant={variant}
      data-machine-state={state}
      className={className}
    >
      {word}
    </Status>
  );
}

/** The states drawn as a plain word: the machine is in contact and needs nothing. */
const QUIET_STATES: ReadonlySet<MachineState> = new Set<MachineState>(["serving", "ready"]);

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

/**
 * The job's progress as the kit's Staged Progress page writes it: what it is doing in words over
 * one bar, a segment per step.
 */
export function JobBar({ job, className }: { job: MachineJob; className?: string }) {
  const progress = jobProgress(job);
  return (
    <div className={className}>
      <div className="flex flex-col gap-2 text-sm">
        {progress.caption}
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
      </div>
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

/**
 * The name a row shows: the alias, except on this server's own row while its alias is still the
 * entry's id (no host name was given), where it reads "This machine".
 */
export function machineName(machine: Pick<MachineInfo, "id" | "alias" | "local">): string {
  return machine.local && (machine.alias === "" || machine.alias === machine.id)
    ? S.machines.card.local
    : machine.alias;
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

/**
 * The row's facts: how the machine is reached, its build and its server's port. The state is said
 * once, beside the name, and the time of the last check is in the Machine sheet. This server's
 * own row names no connection: its "This server" badge already says it.
 */
function rowFacts(machine: MachineInfo): string[] {
  const card = S.machines.card;
  const status = machine.status;
  const port = status?.state === "running" ? (status.port ?? null) : null;
  const facts = machine.local ? [] : [card.ssh];
  if (machine.installed !== null) facts.push(`v${machine.installed.version}`);
  if (port !== null) facts.push(card.port(port));
  return facts;
}

export function MachineCard({
  machine,
  job,
  imageVersion,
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
  const sync = canSyncConfig(machine, imageVersion);
  const updateNeeded = !moving && reading?.kind !== "behind" && outOfDate(machine, imageVersion);
  /** Why what a job would undo waits: the job's own word, or that a request is on its way. */
  const wait = moving ? { disabled: mark.word } : busy ? { disabled: card.busy } : {};
  const menu = (): RowActionItem[] => {
    const items: (RowActionItem | false)[] = [
      canUse(machine, job) &&
        !busy && {
          id: "use-machine",
          label: card.use,
          icon: <MessageSquarePlusIcon />,
          group: "open",
          hotkey: MENU_KEY.new,
          onSelect: onUse,
        },
      {
        id: "machine-settings",
        label: card.settings,
        icon: <SettingsIcon />,
        group: "open",
        hotkey: MENU_KEY.settings,
        onSelect: onOpen,
      },
      sync && {
        id: "sync-config",
        label: card.syncConfig,
        icon: <UploadIcon />,
        group: "change",
        hotkey: MENU_KEY.upload,
        ...wait,
        onSelect: onSyncConfig,
      },
      {
        id: "copy-root",
        label: card.copyRoot,
        icon: <CopyIcon />,
        group: "copy",
        hotkey: MENU_KEY.copy,
        onSelect: () => void writeClipboard(machine.root),
      },
      // This server's own entry has nothing to delete.
      !machine.local && { ...deleteEntry(onDelete, card.delete), ...wait },
    ];
    return items.filter((item) => item !== false);
  };
  const footer: "progress" | "retry" | "notes" | null =
    moving && job !== null
      ? "progress"
      : retry !== null
        ? "retry"
        : mark.reason !== null || waits !== null
          ? "notes"
          : null;
  return (
    <ThingMenu
      getItems={menu}
      render={<Item variant="outline" data-machine={machine.id} onClick={cardBodyClick(onOpen)} />}
    >
      <ItemMedia variant="icon">
        <ServerIcon />
      </ItemMedia>
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          <span className="break-all">{machineName(machine)}</span>
          {/* One order on every row: the name, the state, then what else is true of it. */}
          <MachineStatus state={mark.state} word={mark.word} />
          {/* The local row's name is already 本机 / This machine; only a custom alias needs the tag. */}
          {machine.local && machineName(machine) !== S.machines.card.local && (
            <Badge variant="outline">{S.machines.localTitle}</Badge>
          )}
          {/* A connected machine on another build than this server's still reads as running; the
              badge names that it is behind (a stopped one already says "Update available"). The
              update itself is in the sheet, which a click on the row opens. */}
          {updateNeeded && (
            <Badge variant="outline" data-update-needed="">
              {card.updateNeeded}
            </Badge>
          )}
        </ItemTitle>
        <MetaLine className="text-xs text-muted-foreground">
          {rowFacts(machine).map((fact) => (
            <MetaLineItem key={fact}>{fact}</MetaLineItem>
          ))}
        </MetaLine>
        {/* The data directory on a line of its own, cut in the middle so the leaf folder shows,
            and copyable: a phone shows no title, so the copy is how it reads the whole path. */}
        <div
          className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
          data-machine-root={machine.root}
        >
          <Truncate position="middle" className="font-mono">
            {machine.root}
          </Truncate>
          <CopyButton value={machine.root} size="icon-xs" aria-label={card.copyRoot} />
        </div>
      </ItemContent>
      {/* On a phone the actions take their own line, starting at the text column (the media's
          width and the row's gap: 4 + 2.5 units). */}
      <ItemActions className="flex-wrap max-sm:w-full max-sm:pl-6.5">
        <Button
          variant="outline"
          size="sm"
          data-action="use"
          disabled={busy || !canUse(machine, job)}
          onClick={onUse}
        >
          <MessageSquarePlusIcon />
          {card.use}
        </Button>
        <Button
          variant="outline"
          size="sm"
          data-action="settings"
          aria-haspopup="dialog"
          onClick={onOpen}
        >
          <SettingsIcon />
          {card.settings}
        </Button>
        {/* This server's row keeps the menu's slot empty, so Use and Settings stand in one column
            down the list. */}
        {machine.local ? (
          <span
            aria-hidden="true"
            data-slot="more-slot"
            className="size-7 shrink-0 max-sm:hidden"
          />
        ) : (
          <ThingMenuButton label={card.more} />
        )}
      </ItemActions>
      {footer !== null && (
        <ItemFooter className="flex-col items-stretch pl-6.5">
          {footer === "progress" && job !== null ? (
            <JobBar job={job} className="max-w-md" />
          ) : footer === "retry" && retry !== null ? (
            <RetryRow {...retryStatus(retry, { onRetry, onStop: onStopRetry, held: busy })} />
          ) : (
            <>
              {mark.reason !== null && (
                <ClampedText lines={2} className="text-xs text-muted-foreground">
                  <ClampedTextContent>{mark.reason}</ClampedTextContent>
                  <ClampedTextTrigger />
                </ClampedText>
              )}
              {waits !== null && (
                <p
                  data-use-waits=""
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <InfoIcon aria-hidden="true" className="size-3.5 shrink-0" />
                  {waits}
                </p>
              )}
            </>
          )}
        </ItemFooter>
      )}
    </ThingMenu>
  );
}
