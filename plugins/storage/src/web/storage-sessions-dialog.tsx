/**
 * Clean up old chats and Manage chats (Settings › Storage): the conversations of the Projects
 * the user can open, by size or by last activity, to delete the ones chosen.
 *
 * - Filters on top: an Agent (every one, or one "Project › Agent"), archived or not, last active
 *   more than N days ago (blank for any time; applied once typing rests), and the order. Clean up
 *   old chats opens on archived, idle for a month, everything chosen; Manage chats with no filter
 *   and nothing chosen.
 * - One group of rows (storage-review-list.tsx): the title, an Archived badge, a running mark on a
 *   conversation under way — which cannot be chosen — where it lives, its last activity and its
 *   size (its Trace and its scratchpad). The server lists at most 500; a muted line says so when
 *   more matched.
 * - The foot counts the choice and its size; Delete asks first, then deletes through the archive
 *   page's batch delete (the one way a conversation is deleted), says how many went, lists again,
 *   and the page measures again.
 */
import { useEffect, useRef, useState } from "react";
import {
  Badge,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
import { toastSuccess } from "@prismshadow/penguin-ui";
import type {
  StorageSessionListing,
  StorageSessionRow,
  StorageSessionSort,
  StorageUsage,
} from "../types";
import {
  formatDateTime,
  formatRelativeShort,
  toastApiError,
} from "@prismshadow/penguin-web-plugin";
import { useStore } from "zustand/react";
import { CLEANUP_MAX_DAYS, CLEANUP_MIN_DAYS } from "./storage-cleanup-state";
import { formatSize } from "./storage-format";
import { DeleteConfirm, ReviewFoot } from "./storage-review-foot";
import { ReviewBody, ReviewEmpty, ReviewWaiting } from "./storage-review-body";
import { ReviewList, type ReviewGroup, type ReviewItem } from "./storage-review-list";
import {
  ALL_SESSIONS,
  OLD_SESSIONS,
  chosenSessions,
  createSessionsStore,
  sessionBytes,
  type SessionFilters,
  type SessionsStore,
} from "./storage-sessions-state";
import { S } from "./strings";

/** How long typing in the last-active field rests before the list is read again. */
const DAYS_DEBOUNCE_MS = 400;

const LISTINGS: readonly StorageSessionListing[] = ["all", "archived", "active"];
const SORTS: readonly StorageSessionSort[] = ["size", "age"];

/** The Agent filter's "every Agent" choice (an Agent's value always holds a `/`). */
const ALL_AGENTS = "all";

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

/** A conversation as a review row. */
function rowOf(row: StorageSessionRow): ReviewItem {
  const marks = row.archived || row.running;
  return {
    key: row.sessionId,
    title: row.title ?? S.storage.untitledChat,
    ...(marks
      ? {
          trail: (
            <>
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
    ...(row.running ? { disabled: true, disabledReason: S.storage.chats.running } : {}),
  };
}

export function StorageSessionsDialog({
  preset,
  usage,
  onClose,
  onDeleted,
}: {
  /** Clean up old chats (`old`) or Manage chats (`all`): what the dialog opens on. */
  preset: "old" | "all";
  /** The page's usage: the Projects and Agents the Agent filter offers. */
  usage: StorageUsage;
  onClose: () => void;
  /** Conversations were deleted: the page measures again. */
  onDeleted: () => void;
}) {
  const start = preset === "old" ? OLD_SESSIONS : ALL_SESSIONS;
  const [store] = useState<SessionsStore>(() =>
    createSessionsStore((reason, err) =>
      toastApiError(err, { text: S.storage.actionFailed(reason) }),
    ),
  );
  const state = useStore(store);
  const [agent, setAgent] = useState(ALL_AGENTS);
  const [listing, setListing] = useState<StorageSessionListing>(start.listing);
  const [days, setDays] = useState(start.olderThanDays === null ? "" : String(start.olderThanDays));
  const [sort, setSort] = useState<StorageSessionSort>(start.sort);
  const [confirming, setConfirming] = useState(false);
  // Clean up old chats chooses everything on its first list, and only then: taken when that read
  // is sent, so a read cancelled before it went (a filter changed at once) leaves it waiting.
  const chooseAll = useRef(preset === "old");

  useEffect(() => () => store.getState().dispose(), [store]);

  useEffect(() => {
    const olderThanDays = parseOlderDays(days);
    if (olderThanDays === undefined) return;
    const filters: SessionFilters = { agent: agentOf(agent), listing, olderThanDays, sort };
    const current = store.getState();
    const typed = current.list !== null && current.filters.olderThanDays !== olderThanDays;
    const timer = setTimeout(
      () => {
        const all = chooseAll.current;
        chooseAll.current = false;
        void store.getState().load(filters, { chooseAll: all });
      },
      typed ? DAYS_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [store, agent, listing, days, sort]);

  const chosen = chosenSessions(state);
  const count = chosen.length;
  const bytes = chosen.reduce((n, row) => n + sessionBytes(row), 0);
  const close = () => (state.busy ? undefined : onClose());

  const remove = async () => {
    const deleted = await store.getState().remove();
    setConfirming(false);
    if (deleted === null) return;
    toastSuccess(S.storage.chats.deleted(deleted));
    onDeleted();
  };

  const list = state.list;
  const group: ReviewGroup | null =
    list === null || list.sessions.length === 0
      ? null
      : {
          key: "chats",
          label: S.storage.chats.group,
          total: formatSize(list.sessions.reduce((n, row) => n + sessionBytes(row), 0)),
          items: list.sessions.map((row) => rowOf(row)),
        };

  const title = preset === "old" ? S.storage.cleanOld : S.storage.manageSessions;
  const agentOptions = [
    { value: ALL_AGENTS, label: S.storage.chats.allAgents },
    ...usage.projects.flatMap((project) =>
      project.agents.map((a) => ({
        value: agentValue(project.projectId, a.agentId),
        label: `${project.name} › ${a.name}`,
      })),
    ),
  ];
  return (
    <>
      <Dialog
        open
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:max-w-2xl">
          <DialogHeader className="border-b px-6 py-4">
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <ReviewBody label={title}>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <Choice
                  label={S.storage.chats.agentFilter}
                  value={agent}
                  options={agentOptions}
                  onChange={setAgent}
                  className="col-span-2 w-full sm:w-56"
                />
                <Choice
                  label={S.storage.chats.listingFilter}
                  value={listing}
                  options={LISTINGS.map((l) => ({ value: l, label: S.storage.chats.listing[l] }))}
                  onChange={setListing}
                  className="w-full sm:w-32"
                />
                <Choice
                  label={S.storage.chats.sortFilter}
                  value={sort}
                  options={SORTS.map((o) => ({ value: o, label: S.storage.chats.sort[o] }))}
                  onChange={setSort}
                  className="w-full sm:w-36"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>{S.storage.chats.olderBefore}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  className="w-20"
                  min={CLEANUP_MIN_DAYS}
                  max={CLEANUP_MAX_DAYS}
                  placeholder={S.storage.chats.olderAny}
                  aria-label={S.storage.chats.olderDays}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
                <span>{S.storage.chats.olderAfter}</span>
                {state.loading && list !== null && (
                  <Spinner aria-label={S.storage.loading} className="text-muted-foreground" />
                )}
              </div>
            </div>
            {list === null ? (
              state.error !== null ? (
                <ReviewEmpty>{S.storage.chats.loadFailed(state.error)}</ReviewEmpty>
              ) : (
                <ReviewWaiting />
              )
            ) : (
              <>
                {state.error !== null && (
                  <p className="text-sm text-muted-foreground">
                    {S.storage.chats.loadFailed(state.error)}
                  </p>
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
                  <p className="text-sm text-muted-foreground">
                    {S.storage.chats.truncated(list.sessions.length)}
                  </p>
                )}
              </>
            )}
          </ReviewBody>
          <ReviewFoot
            count={count}
            bytes={bytes}
            busy={state.busy}
            onDelete={() => setConfirming(true)}
          />
        </DialogContent>
      </Dialog>
      <DeleteConfirm
        open={confirming}
        title={S.storage.chats.confirmTitle(count)}
        body={S.storage.chats.confirmBody(count, formatSize(bytes))}
        busy={state.busy}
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
