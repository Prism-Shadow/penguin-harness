/**
 * A conversation's history on its way. `HistoryLoading` stands in for the transcript: at first
 * nothing, then bars, and after a second, for one on another machine, how far it has come and how
 * the link to that machine stands. The line of the link keeps its height when it is empty, so
 * nothing moves as it comes and goes. `HistoryTransferLine` is the same in one line, over a
 * transcript that is there already. The machine is named only once the list of machines has
 * answered.
 */
import { createContext, use, useState, type ReactNode } from "react";
import type { HistoryProgress } from "@prismshadow/penguin-server/api";
import { Skeleton, Spinner } from "@prismshadow/penguin-kit";
import { HourglassIcon } from "lucide-react";
import { HistoryMachineRetry } from "./history-machine-retry";
import {
  S,
  machineForSession,
  transferAmount,
  useMachines,
} from "@prismshadow/penguin-web/internal";

import { QUIET_MS } from "../quiet-time";
import { machineAway } from "./machine-away";
import {
  TRANSCRIPT_COLUMN,
  TRANSCRIPT_SIDES,
  TransferLine,
  useElapsedPast,
} from "./body/transcript-parts";
import { RetryRow, useCountdown } from "./body/retry-parts";

/** How long a read may take before its progress replaces the skeleton. */
const SKELETON_MS = 1_000;

const WaitingSince = createContext<number | null>(null);

/**
 * Since when the page waits for the conversation, first for its record and then for its messages:
 * the bars of the second wait stand where those of the first stood.
 */
export function HistoryWait({ waiting, children }: { waiting: boolean; children: ReactNode }) {
  const [since, setSince] = useState<number | null>(null);
  if (waiting && since === null) setSince(Date.now());
  if (!waiting && since !== null) setSince(null);
  return <WaitingSince value={since}>{children}</WaitingSince>;
}

/** Bars where the transcript's first lines will stand, with the room of its scrollbar. */
export function HistoryBars() {
  const since = use(WaitingSince);
  // Below zero, the fade is that far along when the bars mount.
  const [delay] = useState(() => QUIET_MS - (since === null ? 0 : Date.now() - since));
  return (
    <div
      className={`animate-in overflow-hidden scrollbar-thin scrollbar-gutter-stable fade-in-0 fill-mode-backwards ${TRANSCRIPT_SIDES}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className={`${TRANSCRIPT_COLUMN} space-y-3`}>
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-5 w-1/2" />
      </div>
    </div>
  );
}

/** A machine's name, and whether the list of machines has answered. */
function useMachineAlias(machineId: string | null): { alias: string | null; known: boolean } {
  const machines = useMachines();
  const alias =
    machineId === null
      ? null
      : (machines.state?.machines.find((m) => !m.local && m.machineId === machineId)?.alias ??
        null);
  return { alias, known: machineId === null || alias !== null || machines.settled };
}

/** Whether `active` has held for a second; false again as soon as it stops. */
function useQuietSecond(active: boolean): boolean {
  const [since, setSince] = useState<number | null>(null);
  if (active && since === null) setSince(Date.now());
  if (!active && since !== null) setSince(null);
  return useElapsedPast(active ? (since ?? undefined) : undefined, SKELETON_MS);
}

/**
 * The words for the wait. `slow`, connected but silent for a minute, tries nothing again: there is
 * no count and nothing to press. A reason this build doesn't know is said without a cause.
 */
function waitingWords(
  waiting: NonNullable<HistoryProgress["waiting"]>,
  alias: string | null,
): { now: string; inSeconds?: (seconds: number) => string; retries: boolean } {
  const words = S.chat.historyTransfer;
  const { attempt, maxAttempts: max } = waiting;
  switch (waiting.reason) {
    case "not_connected":
      return {
        now: words.reconnecting(attempt, max),
        inSeconds: (seconds) => words.reconnectIn(seconds, attempt, max),
        retries: true,
      };
    case "unreachable":
      return {
        now: words.unreachable(alias, attempt, max),
        inSeconds: (seconds) => words.unreachableIn(alias, seconds, attempt, max),
        retries: true,
      };
    case "retrying":
      return {
        now: words.asking(attempt, max),
        inSeconds: (seconds) => words.askIn(seconds, attempt, max),
        retries: true,
      };
    case "slow":
      return { now: words.slow(alias), retries: false };
    default:
      return { now: words.waitingOther, retries: false };
  }
}

/** The server's wait for the machine: a retry with its countdown, or a wait. */
function LinkRetry({
  waiting,
  alias,
  onRetryNow,
  size,
  centered = false,
}: {
  waiting: NonNullable<HistoryProgress["waiting"]>;
  alias: string | null;
  onRetryNow?: () => void;
  size: "xs" | "sm";
  centered?: boolean;
}) {
  const words = S.chat.historyTransfer;
  const said = waitingWords(waiting, alias);
  return (
    <RetryRow
      phase="waiting"
      label={said.now}
      {...(said.inSeconds !== undefined
        ? { countdown: said.inSeconds, nextAt: waiting.nextAt }
        : {})}
      retry={
        onRetryNow === undefined || !said.retries
          ? null
          : { label: words.retryNow, onClick: onRetryNow }
      }
      size={size}
      centered={centered}
    />
  );
}

export function HistoryLoading({
  projectId,
  sessionId,
  progress,
  onRetryNow,
}: {
  projectId: string | null;
  sessionId: string;
  /** The window read's progress; null before the first report, and always for this server. */
  progress: HistoryProgress | null;
  /** Reads the window again now. */
  onRetryNow: () => void;
}) {
  const [since] = useState(() => Date.now());
  const past = useElapsedPast(since, SKELETON_MS);
  const machines = useMachines();
  const machineId = progress?.machineId ?? machineForSession(sessionId);
  const { alias, known } = useMachineAlias(machineId);
  if (!past || machineId === null || !known) {
    return <HistoryBars />;
  }

  const away = machineAway(machines.state, machines.settled, machineId);

  const total = progress?.totalBytes ?? 0;
  return (
    <div data-slot="history-loading" className="flex h-full overflow-y-auto px-4">
      <div className="m-auto flex w-full max-w-md flex-col items-center gap-3 py-4 text-center">
        <TransferLine
          size="sm"
          label={S.chat.historyTransfer.window(alias)}
          amount={transferAmount(progress?.doneBytes ?? 0, total)}
          {...(total > 0 ? { value: progress?.doneBytes ?? 0, max: total } : {})}
          className="justify-center text-left"
        />
        <div className="min-h-5 text-sm">
          {away !== null && away.retry !== null ? (
            <HistoryMachineRetry projectId={projectId} away={away} />
          ) : progress !== null && progress.waiting !== null ? (
            <LinkRetry
              waiting={progress.waiting}
              alias={alias}
              onRetryNow={onRetryNow}
              size="sm"
              centered
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The waiting mark in the transfer line's slot: the retry row's own hourglass, in its tone. */
const WAITING_MARK = <HourglassIcon aria-hidden className="text-warning-mark" />;

/**
 * The line over the transcript while a window is read behind it, or the rest of the conversation.
 * Null when nothing is, and for the first second.
 */
export function HistoryTransferLine({
  loading,
  older,
  fill,
}: {
  loading: boolean;
  older: HistoryProgress | null;
  fill: HistoryProgress | null;
}) {
  const active = loading || fill !== null;
  const past = useQuietSecond(active);
  const current = loading ? older : fill;
  const seconds = useCountdown(current?.waiting?.nextAt ?? null);
  // The machine is named only once the machines list has answered, as on every other row: the
  // line's words do not change when the name arrives.
  const { alias, known } = useMachineAlias(current?.machineId ?? null);
  if (!active || !past || !known) return null;
  const words = S.chat.historyTransfer;
  if (loading && older === null) {
    return (
      <span className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
        <Spinner aria-label={S.common.loading} />
        {S.chat.loadingEarlier}
      </span>
    );
  }
  const reading = current!;
  const waiting = reading.waiting === null ? null : waitingWords(reading.waiting, alias);
  const label =
    waiting !== null
      ? waiting.inSeconds !== undefined && seconds !== null && seconds > 0
        ? waiting.inSeconds(seconds)
        : waiting.now
      : loading
        ? S.chat.loadingEarlier
        : reading.phase === "heavy"
          ? words.heavy
          : words.fill;
  return (
    <TransferLine
      mark={waiting !== null ? WAITING_MARK : null}
      label={label}
      amount={transferAmount(reading.doneBytes, reading.totalBytes)}
      {...(reading.totalBytes > 0 ? { value: reading.doneBytes, max: reading.totalBytes } : {})}
    />
  );
}

/** A Trace file on its way from its machine. */
export function HistoryFileLoading({
  since,
  progress,
}: {
  /** When the fetch began. */
  since: number;
  progress: HistoryProgress | null;
}) {
  const past = useElapsedPast(since, SKELETON_MS);
  const { alias, known } = useMachineAlias(progress?.machineId ?? null);
  if (!past || !known) return <Skeleton className="h-40" />;
  const total = progress?.totalBytes ?? 0;
  return (
    <div className="flex flex-col gap-2 py-6">
      <TransferLine
        label={S.chat.historyTransfer.trace(alias)}
        amount={transferAmount(progress?.doneBytes ?? 0, total)}
        {...(total > 0 ? { value: progress?.doneBytes ?? 0, max: total } : {})}
      />
      <div className="min-h-4 text-xs">
        {progress !== null && progress.waiting !== null && (
          <LinkRetry waiting={progress.waiting} alias={alias} size="xs" />
        )}
      </div>
    </div>
  );
}
