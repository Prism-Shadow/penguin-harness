/**
 * The chat dock's scheduled-tasks panel: what will run from here, and when. First the tasks bound
 * to the conversation on screen, then its Agent's others (those that open a new Session each time,
 * or post into another one), each row with when it runs, its switch and its menu. While the
 * conversation has none, everyday suggestions stand in their place. The two ways to add one stand
 * beside the first heading: "Create with AI" composes the request and prefills THIS conversation's
 * composer with it (ScheduleAiModal), "Create manually" opens the shared form pinned to this
 * Session. This panel is the only place a task bound to a conversation is created. A search and the
 * state filter come with a list too long to read at a glance (SEARCH_FROM).
 *
 * The list is the shared store's (schedule-store.ts), so the chat toolbar's alarm-clock mark
 * counts exactly what is listed under this conversation. This panel adds the one
 * refresh trigger the store cannot know about: a slow poll while the tab is actually on screen.
 *
 * Readable by any member; the switch, edit and delete are owner-only, like the settings tab,
 * while the AI path stays open to everyone — asking the agent is a message, not a write.
 *
 * A conversation on a machine runs that machine's Agent, and its tasks are files there: the list
 * is that machine's, and every switch, edit, delete and new task acts on the machine.
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { CircleAlertIcon, MessageSquareIcon, SearchXIcon } from "lucide-react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { ProjectScheduleItem } from "@prismshadow/penguin-library-session/schedules";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  Status,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  AgentLocationContext,
  MENU_KEY,
  S,
  agentDisplayName,
  toastApiError,
  useAgentsOn,
  useLocale,
  useProject,
  useSessionTitle,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
  editEntry,
} from "@prismshadow/penguin-web/internal";
import { AiCreateButtons } from "@prismshadow/penguin-library-agent/web/ai-create";
import { describeSchedule } from "./schedule-describe";
import { ScheduleAiModal } from "./schedule-ai-modal";
import { ScheduleFormModal } from "./schedule-form-modal";
import {
  SCHEDULE_FILTERS,
  SEARCH_FROM,
  byNextRun,
  filterSchedules,
  otherSchedules,
  scheduleTone,
  sessionSchedules,
  type ScheduleFilter,
} from "./schedule-panel-state";

import { refreshSchedules, useProjectSchedules } from "./schedule-store";
import { ScheduleSuggestions } from "./schedule-suggestions";
import { toggleBody } from "./schedule-upsert";

/** How often the list refetches while on screen — about the server's own re-read cadence for the schedule directory. */
const REFRESH_MS = 30_000;

/** One task: its name, when it runs, and at the end its switch and menu. */
function TaskRow({
  item,
  here,
  owner,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: ProjectScheduleItem;
  /** Whether it is bound to the conversation on screen. */
  here: boolean;
  owner: boolean;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const elsewhere = here ? undefined : item.sessionId;
  const chat = useSessionTitle(elsewhere, useProject().currentProject?.projectId ?? null);
  const target = chat === null ? S.schedule.targetOther : S.schedule.targetFact(chat);
  const getItems = () => [
    ...(elsewhere === undefined
      ? []
      : [
          {
            id: "open",
            label: S.schedule.openChat,
            icon: <MessageSquareIcon aria-hidden />,
            group: "open" as const,
            hotkey: MENU_KEY.open,
            onSelect: () => void navigate(`/chat/${elsewhere}`),
          },
        ]),
    ...(owner ? [editEntry(onEdit), deleteEntry(onDelete)] : []),
  ];
  return (
    <ThingMenu getItems={getItems} render={<Item />}>
      <ItemContent>
        <ItemTitle className="w-full min-w-0">
          {/* The prompt is not on screen, nor where an unbound task goes. */}
          <Tooltip>
            <TooltipTrigger render={<span className="truncate" />}>{item.name}</TooltipTrigger>
            <TooltipContent className="max-w-80 whitespace-pre-line">
              {[item.name, item.prompt, item.sessionId === undefined ? S.schedule.targetNew : ""]
                .filter((line) => line !== "")
                .join("\n")}
            </TooltipContent>
          </Tooltip>
          {item.queued && <Badge variant="secondary">{S.schedule.queued}</Badge>}
        </ItemTitle>
        <span className="flex flex-wrap items-center gap-x-2">
          {/* A task that runs as set needs nothing from anyone: only another state is named. */}
          {item.status !== "active" && (
            <Status status={scheduleTone(item.status)}>
              {S.schedule.statusNames[item.status] ?? item.status}
            </Status>
          )}
          <ItemDescription>{item.invalidReason ?? describeSchedule(item, locale)}</ItemDescription>
        </span>
        {elsewhere !== undefined && <ItemDescription>{target}</ItemDescription>}
      </ItemContent>
      {(owner || elsewhere !== undefined) && (
        <ItemActions>
          {owner && (
            <Switch
              checked={item.enabled}
              disabled={busy}
              aria-label={S.agent.scheduleSwitch(item.name)}
              onCheckedChange={onToggle}
            />
          )}
          <ThingMenuButton label={S.agent.scheduleRowActions(item.name)} />
        </ItemActions>
      )}
    </ThingMenu>
  );
}

/**
 * The tasks in the order they stand in: the next to run first, settled as the panel comes to the
 * front or a task comes or goes. A row doesn't walk away under the pointer that switches it off.
 */
function useStandingOrder(items: readonly ProjectScheduleItem[], active: boolean) {
  const keyOf = (item: ProjectScheduleItem) => `${item.agentId}/${item.name}`;
  const known = items.map(keyOf).sort().join("\n");
  const place = useMemo(
    () => new Map(byNextRun(items).map((item, i) => [keyOf(item), i])),
    // The times inside `items` change on every read; the order waits for the two that count.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [known, active],
  );
  return [...items].sort((a, b) => (place.get(keyOf(a)) ?? 0) - (place.get(keyOf(b)) ?? 0));
}

export interface SchedulePanelProps {
  session: SessionInfo;
  /** The server the conversation runs on (null: this one): its Agent's tasks are files there. */
  machineId?: string | null;
  /** Whether this tab is the one on screen (the dock keeps hidden tabs mounted): a hidden tab does not poll. */
  active: boolean;
  /** Writes the AI dialog's prompt into this conversation's composer (see ScheduleAiModal). */
  onPrefillComposer: (text: string) => void;
}

export function SchedulePanel({
  session,
  machineId = null,
  active,
  onPrefillComposer,
}: SchedulePanelProps) {
  const { currentProject, reloadAgents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  /** The Agents of the server the conversation runs on: the AI dialog names its Agent from them. */
  const agents = useAgentsOn(machineId);
  // The shared store's list, narrowed to this conversation; only the first load's failure shows
  // in place, and row actions report via toast.
  const { items: projectItems, error } = useProjectSchedules(
    projectId,
    session.sessionId,
    machineId,
  );
  const items = useStandingOrder(projectItems ?? [], active);
  const here = sessionSchedules(items, session.sessionId);
  const others = otherSchedules(items, session.agentId, session.sessionId);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ScheduleFilter>("all");
  const [busy, setBusy] = useState(false);
  // Form dialog: non-null means open (editing a row, or null for a new task pinned to this Session).
  const [form, setForm] = useState<{ editing: ProjectScheduleItem | null } | null>(null);
  // The task pending deletion confirmation, named by its file: the agent whose directory holds it
  // and the file name, which is what the delete call takes.
  const [deleting, setDeleting] = useState<{ agentId: string; name: string } | null>(null);
  // AI dialog: non-null means open, seeded with a suggestion's prompt or nothing.
  const [ai, setAi] = useState<{ initial: string } | null>(null);

  // On coming to the front, and on a timer while it stays there. Focus and visibility are the
  // store's own business (it refreshes for the session rows' marks too); a hidden tab adds no
  // poll. The refresh re-reads the whole Project, which is the one list both surfaces share, so
  // the poll keeps the rows as fresh as this panel.
  useEffect(() => {
    if (!active) return;
    void refreshSchedules(projectId, machineId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshSchedules(projectId, machineId);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, projectId, machineId]);

  /** After a create or delete: the list, and (on this server) the agent card's schedule count. */
  const changed = () => {
    void refreshSchedules(projectId, machineId);
    if (machineId === null) void reloadAgents();
  };

  /**
   * Toggle: whole-file-replace semantics — resend original fields, only flip enabled. The write
   * names the agent whose schedule directory holds the file, which the Project-wide list stamps
   * on every task; the conversation's own agent is only the right answer for tasks created here.
   */
  const toggle = async (item: ProjectScheduleItem) => {
    if (!projectId) return;
    setBusy(true);
    try {
      await api.updateSchedule(
        projectId,
        item.agentId,
        item.name,
        toggleBody(item, !item.enabled),
        machineId,
      );
      toast.success(item.enabled ? S.schedule.toastDisabled : S.schedule.toastEnabled);
      await refreshSchedules(projectId, machineId);
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = async () => {
    if (!projectId || deleting === null) return;
    setBusy(true);
    try {
      await api.deleteSchedule(projectId, deleting.agentId, deleting.name, machineId);
      // The form may be sitting open on the very task just deleted (the row menu offers both).
      const editing = form?.editing;
      if (editing?.agentId === deleting.agentId && editing?.name === deleting.name) setForm(null);
      changed();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  const openAi = (initial: string) => setAi({ initial });
  const total = here.length + others.length;
  const searching = query.trim() !== "";
  const narrowed = searching || filter !== "all";
  const shownHere = filterSchedules(here, filter, query);
  const shownOthers = filterSchedules(others, filter, query);
  const shown = shownHere.length + shownOthers.length;
  const filterLabels: Record<ScheduleFilter, string> = {
    all: S.schedule.filterAll,
    active: S.schedule.filterActive,
    paused: S.schedule.filterPaused,
  };
  const agent = agents.find((a) => a.agentId === session.agentId);

  // Asking the agent is a message, open to every member; the form writes files and stays with
  // the owner.
  const create = (
    <AiCreateButtons
      onAi={() => openAi("")}
      {...(isOwner ? { onManual: () => setForm({ editing: null }) } : {})}
    />
  );
  const rows = (tasks: readonly ProjectScheduleItem[], areHere: boolean) => (
    <InsetGroupContent>
      {tasks.map((item) => (
        <TaskRow
          key={`${item.agentId}/${item.name}`}
          item={item}
          here={areHere}
          owner={isOwner}
          busy={busy}
          onToggle={() => void toggle(item)}
          onEdit={() => setForm({ editing: item })}
          onDelete={() => setDeleting({ agentId: item.agentId, name: item.name })}
        />
      ))}
    </InsetGroupContent>
  );

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-(--dock-gutter) py-4">
      {projectItems === null ? (
        error !== null ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          // The shape of the rows that are coming.
          <div className="flex flex-col gap-2" aria-busy>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        )
      ) : (
        <>
          {/* A handful is read at a glance; a longer list is searched and narrowed in place. */}
          {(total >= SEARCH_FROM || narrowed) && (
            <div className="flex flex-col gap-2">
              <SearchInput
                value={query}
                placeholder={S.schedule.panelSearchPlaceholder}
                aria-label={S.schedule.panelSearchPlaceholder}
                onValueChange={setQuery}
                onClear={() => setQuery("")}
              />
              <Segmented
                value={filter}
                onValueChange={(v) => setFilter(v as ScheduleFilter)}
                aria-label={S.schedule.panelTitle}
                className="w-full"
              >
                {SCHEDULE_FILTERS.map((value) => (
                  <SegmentedItem key={value} value={value} className="flex-1">
                    {filterLabels[value]}
                  </SegmentedItem>
                ))}
              </Segmented>
              <span role="status" className="text-xs text-muted-foreground empty:hidden">
                {narrowed ? S.schedule.panelMatchCount(shown, total) : ""}
              </span>
            </div>
          )}

          {narrowed && shown === 0 && (
            <Empty className="flex-none">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchXIcon />
                </EmptyMedia>
                <EmptyTitle>
                  {searching ? S.schedule.panelNoMatchFor(query.trim()) : S.schedule.panelNoMatch}
                </EmptyTitle>
              </EmptyHeader>
              <EmptyContent className="flex-row justify-center">
                {searching && (
                  <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                    {S.schedule.clearSearch}
                  </Button>
                )}
                {filter !== "all" && (
                  <Button variant="outline" size="sm" onClick={() => setFilter("all")}>
                    {S.schedule.showAll}
                  </Button>
                )}
              </EmptyContent>
            </Empty>
          )}

          {here.length === 0
            ? !narrowed && (
                <ScheduleSuggestions
                  mode="session"
                  title={S.schedule.panelHereNone}
                  action={create}
                  onPick={openAi}
                />
              )
            : shownHere.length > 0 && (
                <InsetGroup>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <InsetGroupLabel>{S.schedule.panelHere}</InsetGroupLabel>
                    {create}
                  </div>
                  {rows(shownHere, true)}
                </InsetGroup>
              )}

          {shownOthers.length > 0 && (
            <InsetGroup>
              <InsetGroupLabel>
                {S.schedule.panelOthers(agent ? agentDisplayName(agent) : session.agentId)}
              </InsetGroupLabel>
              {rows(shownOthers, false)}
            </InsetGroup>
          )}
        </>
      )}

      {/* The form reads the Agent's location from context: a task of a conversation on a
          machine is written there, with that machine's models and Workspaces. */}
      <AgentLocationContext.Provider value={machineId}>
        <ScheduleFormModal
          open={form !== null}
          // Editing writes back to the file's own agent; creating pins the new task to this
          // conversation, which is this agent's.
          agentId={form?.editing?.agentId ?? session.agentId}
          editing={form?.editing ?? null}
          lockedSessionId={session.sessionId}
          onClose={() => setForm(null)}
          onSaved={changed}
        />
      </AgentLocationContext.Provider>

      <ScheduleAiModal
        open={ai !== null}
        initialValue={ai?.initial ?? ""}
        agents={agents}
        agentId={session.agentId}
        onPrefill={onPrefillComposer}
        onClose={() => setAi(null)}
      />

      {/* Deleting a task cannot be undone, so it is confirmed, saying what goes. */}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleting !== null ? S.schedule.deleteConfirm(deleting.name) : S.schedule.deleteTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>{S.schedule.deleteBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={() => void confirmRemove()}>
              {busy && <Spinner data-icon="inline-start" />}
              {S.common.delete}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
