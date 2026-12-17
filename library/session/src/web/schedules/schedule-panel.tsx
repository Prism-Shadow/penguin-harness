/**
 * The chat dock's scheduled-tasks panel: the tasks bound to the conversation on screen (the
 * Project's schedules filtered to this Session — new-Session tasks belong to the agent and live
 * on its settings tab), searchable and filtered by state, each row with its human schedule
 * line, an enable switch and an overflow menu (edit / delete); a suggestions list of everyday
 * schedules; and the two create buttons in the header — "Create with AI" composes the request
 * and prefills THIS conversation's composer with it (ScheduleAiModal), "Create manually" opens
 * the shared form pinned to this Session. This panel is the only place a task bound to a
 * conversation is created.
 *
 * The list is the shared store's (schedule-store.ts), narrowed to this Session, so the chat
 * toolbar's alarm-clock mark counts exactly what is listed here. This panel adds the one
 * refresh trigger the store cannot know about: a slow poll while the tab is actually on screen.
 *
 * Readable by any member; the switch, edit and delete are owner-only, like the settings tab,
 * while the AI path stays open to everyone — asking the agent is a message, not a write.
 *
 * A conversation on a machine runs that machine's Agent, and its tasks are files there: the list
 * is that machine's, and every switch, edit, delete and new task acts on the machine.
 */
import { useEffect, useState, type ReactElement } from "react";
import {
  AlarmClockIcon,
  CircleAlertIcon,
  EllipsisIcon,
  PencilIcon,
  SearchXIcon,
  Trash2Icon,
  WandSparklesIcon,
} from "lucide-react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type {
  ProjectScheduleItem,
  ScheduleItem,
} from "@prismshadow/penguin-library-session/schedules";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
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
  S,
  toastApiError,
  useAgentsOn,
  useLocale,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { describeSchedule } from "./schedule-describe";
import { ScheduleAiModal } from "./schedule-ai-modal";
import { ScheduleFormModal } from "./schedule-form-modal";
import {
  SCHEDULE_FILTERS,
  filterSchedules,
  scheduleTone,
  sessionSchedules,
  type ScheduleFilter,
} from "./schedule-panel-state";

import { refreshSchedules, useProjectSchedules } from "./schedule-store";
import { ScheduleSuggestions } from "./schedule-suggestions";
import { toggleBody } from "./schedule-upsert";

/** How often the list refetches while on screen — about the server's own re-read cadence for the schedule directory. */
const REFRESH_MS = 30_000;

/** A name that may truncate, with the whole of it and the task's prompt (not on screen) in a tooltip. */
function Tip({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="max-w-80 whitespace-pre-line">{text}</TooltipContent>
    </Tooltip>
  );
}

/** A row's facts line: the status (mark and word), then the schedule — or an invalid file's reason. */
function RowFacts({ item, line }: { item: ScheduleItem; line: string }) {
  return (
    <ItemDescription className="flex min-w-0 items-center gap-2">
      <Status variant="dot" status={scheduleTone(item.status)} className="shrink-0">
        {S.schedule.statusNames[item.status] ?? item.status}
      </Status>
      <span className="min-w-0 truncate">{item.invalidReason ?? line}</span>
    </ItemDescription>
  );
}

/** A row's overflow menu: edit, and delete in the destructive treatment. */
function RowMenu({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={S.schedule.rowActions}>
            <EllipsisIcon />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onEdit}>
          <PencilIcon />
          {S.common.edit}
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <Trash2Icon />
          {S.common.delete}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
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
  const { locale } = useLocale();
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
  const items = projectItems === null ? null : sessionSchedules(projectItems, session.sessionId);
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
  const visible = items === null ? [] : filterSchedules(items, filter, query);
  const searching = query.trim() !== "";
  const filterLabels: Record<ScheduleFilter, string> = {
    all: S.schedule.filterAll,
    active: S.schedule.filterActive,
    paused: S.schedule.filterPaused,
  };

  const narrowed = searching || filter !== "all";

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto px-(--dock-gutter) py-4">
      {/* The dock tab already names the panel, so the header is what it is for and the two ways
          to add a task. Asking the agent is a message, open to every member; the form writes
          files and stays with the owner. */}
      <header className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{S.schedule.panelSubtitle}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => openAi("")}>
            <WandSparklesIcon data-icon="inline-start" />
            {S.aiCreate.withAi}
          </Button>
          {isOwner && (
            <Button size="sm" variant="outline" onClick={() => setForm({ editing: null })}>
              <PencilIcon data-icon="inline-start" />
              {S.aiCreate.manual}
            </Button>
          )}
        </div>
      </header>

      {/* Search and the state filter narrow the list in place; while they do, a line says how
          many of the conversation's tasks are shown. */}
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
          {items !== null && items.length > 0 && narrowed
            ? S.schedule.panelMatchCount(visible.length, items.length)
            : ""}
        </span>
      </div>

      {items === null ? (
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
      ) : items.length === 0 ? (
        <Empty className="flex-none border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlarmClockIcon />
            </EmptyMedia>
            <EmptyTitle>{S.schedule.panelEmpty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : visible.length === 0 ? (
        <Empty className="flex-none border">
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
      ) : (
        <ItemGroup className="gap-2">
          {visible.map((item) => (
            <Item key={item.name} variant="outline" size="sm">
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full min-w-0">
                  {/* The name leads the tooltip, then the prompt the row does not show: a task
                      name is a file name and truncates in a dock this narrow. */}
                  <Tip text={`${item.name}\n${item.prompt}`}>
                    <span className="truncate">{item.name}</span>
                  </Tip>
                  {item.queued && <Badge variant="secondary">{S.schedule.queued}</Badge>}
                </ItemTitle>
                <RowFacts item={item} line={describeSchedule(item, locale)} />
              </ItemContent>
              {isOwner && (
                <ItemActions>
                  <Switch
                    checked={item.enabled}
                    disabled={busy}
                    aria-label={item.enabled ? S.schedule.disable : S.schedule.enable}
                    onCheckedChange={() => void toggle(item)}
                  />
                  <RowMenu
                    onEdit={() => setForm({ editing: item })}
                    onDelete={() => setDeleting({ agentId: item.agentId, name: item.name })}
                  />
                </ItemActions>
              )}
            </Item>
          ))}
        </ItemGroup>
      )}

      {!searching && <ScheduleSuggestions mode="session" onPick={openAi} />}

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
