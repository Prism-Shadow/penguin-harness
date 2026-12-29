/**
 * The dock's scheduled-tasks panel: the tasks of the conversation on screen, then its Agent's
 * others. While it has none of its own, suggestions stand in their place. It is the only place where
 * a task bound to a conversation is made: in words by its Agent, which every member can ask, or in
 * the form, which writes a file and is the owner's, as are the switch, the edit and the delete.
 *
 * A conversation on a machine has its tasks there, and everything here acts on that machine.
 */
import { useEffect, useMemo, useState } from "react";
import { CircleAlertIcon, SearchXIcon } from "lucide-react";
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
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupHeader,
  InsetGroupLabel,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  toast,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  AgentLocationContext,
  S,
  agentDisplayName,
  toastApiError,
  useAgentsOn,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { ScheduleAiModal } from "./schedule-ai-modal";
import { ScheduleCreate } from "./schedule-create";
import { ScheduleFormModal } from "./schedule-form-modal";
import {
  SCHEDULE_FILTERS,
  SEARCH_FROM,
  byNextRun,
  filterSchedules,
  otherSchedules,
  sessionSchedules,
  type ScheduleFilter,
} from "./schedule-panel-state";
import { noteSavedSchedule, refreshSchedules, useProjectSchedules } from "./schedule-store";
import { ScheduleRow } from "./schedule-row";
import { ScheduleSuggestions } from "./schedule-suggestions";
import { taskTitle, toggleBody } from "./schedule-upsert";

/** How often the list is read again while on screen: about as often as the server reads the files. */
const REFRESH_MS = 30_000;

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
  /** Whether this tab is in front: a hidden one is not read again. */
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
  const { currentProject, reloadAgents, agentsFailure } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  /** The Agents of the server the conversation runs on: the AI dialog names its Agent from them. */
  const agents = useAgentsOn(machineId);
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
  /** The open form: `editing` is null for a new task. */
  const [form, setForm] = useState<{ editing: ProjectScheduleItem | null } | null>(null);
  const [deleting, setDeleting] = useState<ProjectScheduleItem | null>(null);
  /** The prompt the open AI dialog starts from. */
  const [ai, setAi] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    void refreshSchedules(projectId, machineId);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshSchedules(projectId, machineId);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, projectId, machineId]);

  /** A task came or went: the Agent's card counts them too. */
  const changed = () => {
    void refreshSchedules(projectId, machineId);
    if (machineId === null) void reloadAgents();
  };

  const toggle = async (item: ProjectScheduleItem) => {
    if (!projectId) return;
    setBusy(true);
    try {
      const saved = await api.updateSchedule(
        projectId,
        item.agentId,
        item.name,
        toggleBody(item, !item.enabled),
        machineId,
      );
      noteSavedSchedule(projectId, { ...saved, agentId: item.agentId }, machineId);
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
  const formAgentId = form?.editing?.agentId ?? session.agentId;

  const create = (
    <ScheduleCreate
      variant="outline"
      onAi={() => setAi("")}
      {...(isOwner ? { onManual: () => setForm({ editing: null }) } : {})}
    />
  );
  const rows = (tasks: readonly ProjectScheduleItem[], areHere: boolean) => (
    <InsetGroupContent>
      {tasks.map((item) => (
        <ScheduleRow
          key={`${item.agentId}/${item.name}`}
          item={item}
          group={areHere ? "here" : "others"}
          owner={isOwner}
          busy={busy}
          onToggle={() => void toggle(item)}
          onEdit={() => setForm({ editing: item })}
          onDelete={() => setDeleting(item)}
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

          {here.length === 0 && !narrowed ? (
            <ScheduleSuggestions
              mode="session"
              title={S.schedule.panelHereNone}
              action={create}
              onPick={setAi}
            />
          ) : (
            // The heading keeps its place, and the button with it, whatever a search leaves.
            <InsetGroup>
              <InsetGroupHeader>
                <InsetGroupLabel>{S.schedule.panelHere}</InsetGroupLabel>
                <InsetGroupAction>{create}</InsetGroupAction>
              </InsetGroupHeader>
              {shownHere.length > 0
                ? rows(shownHere, true)
                : shown > 0 && (
                    <InsetGroupDescription>{S.schedule.panelNoMatch}</InsetGroupDescription>
                  )}
            </InsetGroup>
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

          {shownOthers.length > 0 && (
            <InsetGroup>
              {agent === undefined && agents.length === 0 && agentsFailure === null ? (
                // Its name is still being read; the id is no name to show meanwhile.
                <Skeleton className="w-fit">
                  <InsetGroupLabel>{S.schedule.panelOthers(session.agentId)}</InsetGroupLabel>
                </Skeleton>
              ) : (
                <InsetGroupLabel>
                  {S.schedule.panelOthers(agent ? agentDisplayName(agent) : session.agentId)}
                </InsetGroupLabel>
              )}
              {rows(shownOthers, false)}
            </InsetGroup>
          )}
        </>
      )}

      {/* A machine's task is written there, with that machine's models and Workspaces. */}
      <AgentLocationContext.Provider value={machineId}>
        <ScheduleFormModal
          open={form !== null}
          agentId={formAgentId}
          editing={form?.editing ?? null}
          // Editing another conversation's task leaves it where it goes.
          {...(!form?.editing || form.editing.sessionId === session.sessionId
            ? { lockedSessionId: session.sessionId }
            : {})}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            if (projectId)
              noteSavedSchedule(projectId, { ...saved, agentId: formAgentId }, machineId);
            changed();
          }}
        />
      </AgentLocationContext.Provider>

      <ScheduleAiModal
        open={ai !== null}
        initialValue={ai ?? ""}
        agents={agents}
        agentId={session.agentId}
        onPrefill={onPrefillComposer}
        onClose={() => setAi(null)}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
      >
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleting !== null
                ? S.schedule.deleteConfirm(taskTitle(deleting))
                : S.schedule.deleteTitle}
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
