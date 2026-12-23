/**
 * How a conversation's history coming over from its machine is shown.
 *
 * `HistoryLoading` stands in for the transcript until its newest messages arrive. Most reads are
 * over in a few frames, so it says nothing at first and the skeleton (`HistoryBars`) fades in after
 * that. For the rest of the first second it is all there is, so a fast read flashes nothing else;
 * a conversation on this server keeps the skeleton throughout, since its reads report no
 * progress. Past that second, for a conversation on a machine: the transfer row (where the
 * messages come from, the amount against the whole, a thin bar), centred where the could-not-load
 * notice would stand, and under it how the link stands when it does not — the machine's own retry
 * row while the machine reads as away (the Machines page's account of it, built as the
 * could-not-load notice builds it), or the server's retry of the link to it (the attempt, the
 * countdown, Retry now). The line under the transfer row keeps its height whether or not anything
 * is in it, so the row does not move when the link drops or comes back.
 *
 * `HistoryTransferLine` is the one line at the transcript's top, in the older-history row, while
 * a read runs behind the transcript: an older window coming over (the first paint's backfill is
 * one such read from its first window to its last), or the rest of the conversation syncing
 * behind the first paint. Like the skeleton it says nothing for its first second, and it goes when
 * the read does — the data changed: there is nothing left to fetch. While the server waits for
 * the machine the same line says so: the hourglass in its mark slot and the waiting words in its
 * sentence, the amount and the bar as they stood — one line in one ink, in one place, from the
 * first byte to the last.
 *
 * Nothing on these rows changes while its data does not: the machine is named only once the
 * machine list has answered (the skeleton stays until then, then the row keeps the name it
 * started with), and the link's state is said by what the server reports of it — a machine that
 * is not connected is not one that is slow to answer.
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

import { machineAway } from "./machine-away";
import {
  RetryRow,
  TRANSCRIPT_COLUMN,
  TRANSCRIPT_SIDES,
  TransferLine,
  useCountdown,
  useElapsedPast,
} from "./body/transcript-parts";

/** How long a read may take before its progress replaces the skeleton. */
const SKELETON_MS = 1_000;

/** How long the page waits before it shows bars: gone again after a few frames, they only flash. */
const QUIET_MS = 150;

const WaitingSince = createContext<number | null>(null);

/**
 * Remembers since when the page waits for the conversation it opens, first for its record and then
 * for its messages: the bars of the second wait stand where those of the first one stood.
 */
export function HistoryWait({ waiting, children }: { waiting: boolean; children: ReactNode }) {
  const [since, setSince] = useState<number | null>(null);
  if (waiting && since === null) setSince(Date.now());
  if (!waiting && since !== null) setSince(null);
  return <WaitingSince value={since}>{children}</WaitingSince>;
}

/**
 * The transcript's place while it is read: bars where its first lines will stand, on the same
 * column, with the scrollbar's gutter kept free as the scroller keeps it.
 */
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

/**
 * A machine's alias from the live machines account, and whether the account has answered: a
 * row that names the machine waits for it, so its words do not change when the name arrives.
 */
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
 * The words for the server's wait on the machine. A retry (`not_connected`: it reconnects;
 * `unreachable`: connected, but the machine's server is not reached; `retrying`: connected and
 * silent, it asks again) says its attempt out of the most it makes and counts down to the next,
 * and can be made now. `slow` — connected and beating, but no data for a minute — retries
 * nothing: no attempt, no countdown, nothing to press. A reason this build does not know is said
 * plainly, without guessing at its cause.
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

/**
 * The server's wait on the machine, as the shared retry row, in the words of what it reports
 * (waitingWords): a retry with its countdown and Retry now, or a wait that retries nothing.
 */
function LinkRetry({
  waiting,
  alias,
  onRetryNow,
  size,
  className = "",
}: {
  waiting: NonNullable<HistoryProgress["waiting"]>;
  alias: string | null;
  onRetryNow?: () => void;
  size: "xs" | "sm";
  className?: string;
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
      className={className}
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
              className="justify-center text-left"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The waiting mark in the transfer line's slot: the retry row's own hourglass, in its tone. */
const WAITING_MARK = <HourglassIcon aria-hidden className="text-warning" />;

/**
 * The older-history row while a read runs behind the transcript, or null when none does: an
 * older window being read (`loading`: its progress when the server reports one, the plain
 * spinner line when it does not, as for a Session on this server), else the sync behind the
 * first paint — and, while the server waits on the machine, the same line saying so. Nothing
 * for the first second, as the skeleton.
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

/**
 * A Trace file being brought over from its machine before the Trace panel opens it: the
 * skeleton for the first second, then the transfer row (where it comes from, the amount against
 * the whole, a thin bar) and the server's retry of the link while it drops.
 */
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
