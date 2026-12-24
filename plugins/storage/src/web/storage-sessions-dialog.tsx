/**
 * Clean up old chats and Manage chats (Settings › Conversations & storage): the conversations of
 * the Projects the user can open, by size or by last activity, to delete the ones chosen. Like the
 * temporary files review, each is a page of its own (settings-page.ts) in the reviews' frame
 * (storage-review-body.tsx).
 *
 * - Filters on top: an Agent (every one, or one "Project › Agent"), archived or not, last active
 *   more than N days ago (blank for any time; applied once typing rests), and the order. Clean up
 *   old chats opens on what was idle for a month, Manage chats with no filter. Neither chooses
 *   anything by itself: a chat deleted here is gone for good. The filters, the list and the choice
 *   are kept while the reader is on another page.
 * - One group of rows (storage-review-list.tsx): the title, an Archived badge, a running mark on a
 *   conversation under way — which cannot be chosen — where it lives, its last activity and its
 *   size (its Trace and its scratchpad). The server lists at most 500; a muted line says so when
 *   more matched. A conversation pinned in the sidebar is marked too.
 * - The head's button chooses every row listed but the pinned ones, which are ticked one by one, and
 *   says how many that is. The foot's button names the count and the size, and waits while the rows
 *   are not yet those of the filters shown. It asks first (the count to type when it is more than
 *   ten), and what it asks is what goes, whatever the list does meanwhile. The archive page's batch
 *   delete (the one way a conversation is deleted) does it. A chat used since it was ticked is kept; a
 *   server too old to tell is said to be, and nothing can be deleted.
 *   While many go, the dialog counts them and can stop; it is there again for a reader who left and
 *   came back. One message says how many went, and how many stayed and why: over the list, until the
 *   next delete, and as a toast for a reader who is elsewhere by then. The list is read again.
 *   Deleting a chat does not move the measurement by itself, so a new one is asked for.
 */
import { useEffect, useMemo, useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { toastError, toastInfo, toastSuccess } from "@prismshadow/penguin-ui";
import type {
  StorageSessionListing,
  StorageSessionRow,
  StorageSessionSort,
  StorageUsage,
} from "../types";
import {
  failureNode,
  formatDateTime,
  formatRelativeShort,
  pinnedSessions,
  toastApiError,
  type SettingsPageProps,
} from "@prismshadow/penguin-web-plugin";
import { useStore } from "zustand/react";
import { CLEANUP_MAX_DAYS, CLEANUP_MIN_DAYS } from "./storage-cleanup-state";
import { formatSize } from "./storage-format";
import { useKept, useUsageStore, useKeptState } from "./storage-kept";
import { DeleteConfirm, ReviewFoot } from "./storage-review-foot";
import { ReviewEmpty, ReviewPage, ReviewWaiting } from "./storage-review-body";
import { ReviewList, type ReviewGroup, type ReviewItem } from "./storage-review-list";
import {
  ALL_SESSIONS,
  OLD_SESSIONS,
  chosenSessions,
  createSessionsStore,
  sessionBytes,
  BATCH_MAX,
  type RemoveOutcome,
  type SessionFilters,
} from "./storage-sessions-state";
import { S } from "./strings";

/** How long typing in the last-active field rests before the list is read again. */
const DAYS_DEBOUNCE_MS = 400;

const LISTINGS: readonly StorageSessionListing[] = ["all", "archived", "active"];
const SORTS: readonly StorageSessionSort[] = ["size", "age"];

/** The Agent filter's "every Agent" choice (an Agent's value always holds a `/`). */
const ALL_AGENTS = "all";

/** The usage's Projects before it is read: one array, so waiting for it draws nothing again. */
const NO_PROJECTS: StorageUsage["projects"] = [];

/** An Agent picked in the filter, as one option value: its Project and its id (neither holds a `/`). */
const agentValue = (projectId: string, agentId: string) => `${projectId}/${agentId}`;

function agentOf(value: string): SessionFilters["agent"] {
  const slash = value.indexOf("/");
  return slash < 0 ? null : { projectId: value.slice(0, slash), agentId: value.slice(slash + 1) };
}

/**
 * The last-active field: blank is any time (null), a number the server accepts is that many days,
 * and anything else is not a filter yet (undefined: the list stays as it is).
 */
function parseOlderDays(text: string): number | null | undefined {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= CLEANUP_MIN_DAYS && n <= CLEANUP_MAX_DAYS ? n : undefined;
}

const sameFilters = (a: SessionFilters, b: SessionFilters) =>
  a.agent?.projectId === b.agent?.projectId &&
  a.agent?.agentId === b.agent?.agentId &&
  a.listing === b.listing &&
  a.olderThanDays === b.olderThanDays &&
  a.sort === b.sort;

/** The conversations of `rows` pinned in this browser's sidebar. */
function pinnedOf(rows: readonly StorageSessionRow[]): ReadonlySet<string> {
  const pinned = new Set<string>();
  for (const projectId of new Set(rows.map((row) => row.projectId)))
    for (const id of pinnedSessions(projectId)) pinned.add(id);
  return pinned;
}

/** A conversation as a review row. */
function rowOf(row: StorageSessionRow, pinned: boolean): ReviewItem {
  const marks = row.archived || row.running || pinned;
  return {
    key: row.sessionId,
    title: row.title ?? S.storage.untitledChat,
    ...(marks
      ? {
          trail: (
            <>
              {pinned && <Badge variant="secondary">{S.storage.chats.pinned}</Badge>}
              {row.archived && <Badge variant="secondary">{S.storage.chats.archived}</Badge>}
              {row.running && (
                <Tooltip>
                  <TooltipTrigger render={<span className="inline-flex shrink-0" />}>
                    <Spinner aria-label={S.storage.chats.running} className="size-3.5" />
                  </TooltipTrigger>
                  <TooltipContent>{S.storage.chats.running}</TooltipContent>
                </Tooltip>
              )}
            </>
          ),
        }
      : {}),
    meta: `${row.projectName} › ${row.agentName}`,
    time: formatRelativeShort(row.lastActiveAt),
    timeTitle: formatDateTime(row.lastActiveAt),
    value: formatSize(sessionBytes(row)),
    ...(pinned ? { apart: true } : {}),
    ...(row.running ? { disabled: true, disabledReason: S.storage.chats.running } : {}),
  };
}

/** What a delete came to, over the list: all of it, with the reason and a report where it failed. */
function Result({ outcome }: { outcome: RemoveOutcome }) {
  const { chats } = S.storage;
  const { failure } = outcome;
  const said = chats.outcome(outcome);
  return (
    <Alert variant={failure !== undefined || outcome.failed > 0 ? "destructive" : "default"}>
      <AlertTitle className="tabular-nums">
        {failure === undefined
          ? said
          : failureNode(failure.error, { text: chats.brokeOff(said, failure.reason) })}
      </AlertTitle>
    </Alert>
  );
}

/** More conversations than this go at once only after their count is typed. */
const TYPE_ABOVE = 10;

/** What a review opens on: its first filters. */
const PRESETS = {
  old: { start: OLD_SESSIONS, title: () => S.storage.cleanOld },
  all: { start: ALL_SESSIONS, title: () => S.storage.manageSessions },
} as const;

/** The filters as they stand in their controls. */
interface FilterForm {
  agent: string;
  listing: StorageSessionListing;
  days: string;
  sort: StorageSessionSort;
}

export const StorageOldChatsReview = (props: SettingsPageProps) => (
  <SessionsReview preset="old" {...props} />
);
export const StorageAllChatsReview = (props: SettingsPageProps) => (
  <SessionsReview preset="all" {...props} />
);

function SessionsReview({ preset, kept, foot }: SettingsPageProps & { preset: "old" | "all" }) {
  const { start, title } = PRESETS[preset];
  const store = useKept(kept, `review:${preset}`, createSessionsStore);
  const state = useStore(store);
  // The Agent filter offers the usage's Projects and Agents.
  const usage = useUsageStore(kept);
  const projects = useStore(usage, (s) => s.usage?.projects ?? NO_PROJECTS);
  const [form, setForm] = useKeptState<FilterForm>(kept, `review:${preset}:filters`, {
    agent: ALL_AGENTS,
    listing: start.listing,
    days: start.olderThanDays === null ? "" : String(start.olderThanDays),
    sort: start.sort,
  });
  const patch = (part: Partial<FilterForm>) => setForm({ ...form, ...part });
  const { agent, listing, days, sort } = form;
  const [confirming, setConfirming] = useState(false);

  useEffect(() => store.getState().show(), [store]);
  useEffect(() => {
    void usage.getState().load();
    return () => usage.getState().dispose();
  }, [usage]);

  useEffect(() => {
    const olderThanDays = parseOlderDays(days);
    if (olderThanDays === undefined) return;
    const filters: SessionFilters = { agent: agentOf(agent), listing, olderThanDays, sort };
    const current = store.getState();
    const typed = current.list !== null && current.filters.olderThanDays !== olderThanDays;
    const timer = setTimeout(
      () => void store.getState().load(filters),
      typed ? DAYS_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [store, agent, listing, days, sort]);

  const { asked, run, ended } = state;
  const going = asked?.ids.length ?? 0;
  const chosen = chosenSessions(state);
  const count = chosen.length;
  const bytes = chosen.reduce((n, row) => n + sessionBytes(row), 0);

  // The rows are those of the filters shown: not while a change of them waits or is being read.
  const olderThanDays = parseOlderDays(days);
  const oldServer = state.list !== null && state.list.asOf === undefined;
  const settled =
    !oldServer &&
    !state.loading &&
    state.error === null &&
    olderThanDays !== undefined &&
    sameFilters(state.filters, { agent: agentOf(agent), listing, olderThanDays, sort });
  const ask = () => {
    if (store.getState().ask() !== null) setConfirming(true);
  };

  const remove = async () => {
    if (asked === null) return;
    const removing = store.getState().remove(asked);
    // The run holds the dialog from here on.
    setConfirming(false);
    const outcome = await removing;
    const { deleted, failed, unsure, left, failure } = outcome;
    if (!store.getState().onScreen) {
      const said = S.storage.chats.outcome(outcome);
      if (failure !== undefined) toastApiError(failure.error, { text: said });
      else if (failed > 0) toastError(said);
      else if (left > 0 || deleted === 0) toastInfo(said);
      else toastSuccess(said);
    }
    if (deleted + unsure > 0) void usage.getState().refresh();
  };

  const list = state.list;
  const pinned = useMemo(() => pinnedOf(list?.sessions ?? []), [list]);
  const apart = (list?.sessions ?? []).filter((row) => row.running || pinned.has(row.sessionId));
  const group: ReviewGroup | null =
    list === null || list.sessions.length === 0
      ? null
      : {
          key: "chats",
          label: S.storage.chats.group,
          total: formatSize(list.sessions.reduce((n, row) => n + sessionBytes(row), 0)),
          selectAll: S.storage.chats.selectShown(list.sessions.length - apart.length),
          ...(apart.length > 0 ? { note: S.storage.chats.leftOut(apart.length) } : {}),
          items: list.sessions.map((row) => rowOf(row, pinned.has(row.sessionId))),
        };

  const agentOptions = [
    { value: ALL_AGENTS, label: S.storage.chats.allAgents },
    ...projects.flatMap((project) =>
      project.agents.map((a) => ({
        value: agentValue(project.projectId, a.agentId),
        label: `${project.name} › ${a.name}`,
      })),
    ),
  ];
  return (
    <>
      <ReviewPage
        label={title()}
        view={
          list === null
            ? state.error !== null
              ? "failed"
              : "waiting"
            : group === null
              ? "empty"
              : "list"
        }
        controls={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {/* The page's own width decides, not the window's: the sidebar takes its part of it. */}
            <div className="grid w-full grid-cols-2 gap-2 @2xl/page-frame:flex @2xl/page-frame:w-auto">
              <Choice
                label={S.storage.chats.agentFilter}
                value={agent}
                options={agentOptions}
                onChange={(next) => patch({ agent: next })}
                className="col-span-2 w-full @2xl/page-frame:w-48"
              />
              <Choice
                label={S.storage.chats.listingFilter}
                value={listing}
                options={LISTINGS.map((l) => ({ value: l, label: S.storage.chats.listing[l] }))}
                onChange={(next) => patch({ listing: next })}
                className="w-full @2xl/page-frame:w-28"
              />
              <Choice
                label={S.storage.chats.sortFilter}
                value={sort}
                options={SORTS.map((o) => ({ value: o, label: S.storage.chats.sort[o] }))}
                onChange={(next) => patch({ sort: next })}
                className="w-full @2xl/page-frame:w-32"
              />
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className="whitespace-nowrap">{S.storage.chats.olderBefore}</span>
              <Input
                type="number"
                inputMode="numeric"
                data-size="sm"
                className="w-16"
                min={CLEANUP_MIN_DAYS}
                max={CLEANUP_MAX_DAYS}
                placeholder={S.storage.chats.olderAny}
                aria-label={S.storage.chats.olderDays}
                value={days}
                onChange={(e) => patch({ days: e.target.value })}
              />
              <span className="whitespace-nowrap">{S.storage.chats.olderAfter}</span>
              {state.loading && list !== null && (
                <Spinner aria-label={S.storage.loading} className="text-muted-foreground" />
              )}
            </div>
          </div>
        }
      >
        {list === null ? (
          state.error !== null ? (
            <ReviewEmpty>{S.storage.chats.loadFailed(state.error)}</ReviewEmpty>
          ) : (
            <ReviewWaiting />
          )
        ) : (
          <>
            {ended !== null && <Result outcome={ended} />}
            {state.error !== null && (
              <p className="px-4 text-sm text-muted-foreground">
                {S.storage.chats.loadFailed(state.error)}
              </p>
            )}
            {oldServer && (
              <Alert variant="warning">
                <TriangleAlertIcon />
                <AlertDescription>{S.storage.chats.oldServer}</AlertDescription>
              </Alert>
            )}
            {group === null ? (
              <ReviewEmpty>{S.storage.chats.empty}</ReviewEmpty>
            ) : (
              <ReviewList
                groups={[group]}
                selected={state.selected}
                onChange={(next) => store.getState().setSelected(next)}
              />
            )}
            {list.truncated && (
              <p className="px-4 text-sm text-muted-foreground">
                {S.storage.chats.truncated(list.sessions.length)}
              </p>
            )}
          </>
        )}
      </ReviewPage>
      {foot(
        group === null ? null : (
          <ReviewFoot
            count={count}
            status={
              count === 0
                ? S.storage.chats.chooseFirst
                : S.storage.chats.chosen(count, list?.sessions.length ?? 0)
            }
            label={S.storage.chats.deleteChosen(count, formatSize(bytes))}
            busy={run !== null || !settled}
            onDelete={ask}
          />
        ),
      )}
      <DeleteConfirm
        open={confirming || run !== null}
        title={S.storage.chats.confirmTitle(going)}
        body={S.storage.chats.confirmBody(going, formatSize(asked?.bytes ?? 0))}
        label={S.storage.chats.confirmDelete(going)}
        typed={going > TYPE_ABOVE ? String(going) : undefined}
        busy={run !== null}
        progress={
          run !== null && going > BATCH_MAX
            ? {
                ...run,
                total: going,
                title: S.storage.chats.deletingTitle(going),
                body: S.storage.chats.deletingBody,
                label: run.stopping
                  ? S.storage.chats.stopping(run.done, going)
                  : S.storage.chats.deleting(run.done, going),
                onStop: () => store.getState().stop(),
              }
            : undefined
        }
        onClose={() => setConfirming(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}

/** A filter: the kit's Select over labelled choices, named by what it filters. */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        const hit = options.find((option) => option.value === next);
        if (hit !== undefined) onChange(hit.value);
      }}
    >
      <SelectTrigger size="sm" aria-label={label} className={`min-w-0 ${className ?? ""}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
