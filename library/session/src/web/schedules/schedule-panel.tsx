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
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import {
  CheckIcon,
  EllipsisIcon,
  InfoIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  Trash2Icon,
} from "lucide-react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type {
  ProjectScheduleItem,
  ScheduleItem,
} from "@prismshadow/penguin-library-session/schedules";
import {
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
  EmptyDescription,
  EmptyHeader,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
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
import { AiCreateButtons } from "@prismshadow/penguin-library-agent/web/ai-create";
import { describeSchedule } from "./schedule-describe";
import { ScheduleAiModal } from "./schedule-ai-modal";
import { ScheduleFormModal } from "./schedule-form-modal";
import {
  SCHEDULE_FILTERS,
  filterSchedules,
  scheduleGlyph,
  sessionSchedules,
  type ScheduleFilter,
} from "./schedule-panel-state";

import { refreshSchedules, useProjectSchedules } from "./schedule-store";
import { ScheduleSuggestions } from "./schedule-suggestions";
import { toggleBody } from "./schedule-upsert";

/** How often the list refetches while on screen — about the server's own re-read cadence for the schedule directory. */
const REFRESH_MS = 30_000;

/** Text that may truncate, with the whole of it (and any extra lines) in a tooltip. */
function Tip({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent className="max-w-80 whitespace-pre-line">{text}</TooltipContent>
    </Tooltip>
  );
}

/** The row's leading state mark; an invalid file wears the info circle in the danger tone, its reason in the tooltip. */
function StateGlyph({ item }: { item: ScheduleItem }) {
  const glyph = scheduleGlyph(item.status);
  const name = S.schedule.statusNames[item.status] ?? item.status;
  // The state marks: a filled play for an armed task, pause bars, a check for the settled states.
  const Icon =
    glyph === "play" ? PlayIcon : glyph === "pause" ? PauseIcon : glyph === "check" ? CheckIcon : InfoIcon;
  return (
    <Tip text={item.invalidReason ?? name}>
      <span
        className={cn(
          "flex shrink-0",
          glyph === "play"
            ? "text-success"
            : glyph === "alert"
              ? "text-destructive"
              : "text-muted-foreground",
        )}
      >
        <Icon className={cn("size-4", glyph === "play" && "fill-current")} aria-hidden />
        <span className="sr-only">{name}</span>
      </span>
    </Tip>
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
      <DropdownMenuContent align="end" className="w-32">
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

/** The list's empty and no-match line. */
function ListEmpty({ children }: { children: ReactNode }) {
  return (
    <Empty className="rounded-lg border border-dashed p-6">
      <EmptyHeader>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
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

  return (
    <div className="h-full overflow-y-auto p-3">
      <div className="flex flex-col gap-3">
        {/* The two create paths, on a row of their own under the title rather than beside it.
            This panel lives in a dock whose width the user drags, and a title block that may
            shrink to nothing (min-w-0, which the subtitle needs) can never push a neighbour on
            to a second line — so a side-by-side header squeezes the buttons instead of wrapping
            them, and at the right dock's usual width they clip. A row of their own costs one
            line at every width and clips at none. */}
        <div className="flex flex-col gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">{S.schedule.panelTitle}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{S.schedule.panelSubtitle}</p>
          </div>
          {/* The AI half is open to every member — asking the agent for a task is a message,
              not a write — while the form writes files and stays with the owner. */}
          <AiCreateButtons
            size="sm"
            onAi={() => openAi("")}
            {...(isOwner ? { onManual: () => setForm({ editing: null }) } : {})}
          />
        </div>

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

        {items === null ? (
          error !== null ? (
            <p className="text-xs text-destructive">{error}</p>
          ) : (
            <div className="flex flex-col gap-2" aria-busy>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          )
        ) : items.length === 0 ? (
          <ListEmpty>{S.schedule.panelEmpty}</ListEmpty>
        ) : visible.length === 0 ? (
          <ListEmpty>{S.schedule.panelNoMatch}</ListEmpty>
        ) : (
          <ItemGroup className="gap-1">
            {visible.map((item) => {
              const line = describeSchedule(item, locale);
              return (
                <Item key={item.name} size="xs" className="hover:bg-accent/50">
                  <ItemMedia>
                    <StateGlyph item={item} />
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle className="w-full min-w-0 font-normal">
                      {/* The name leads the tooltip, not just the prompt: a task name is a file
                          name and truncates in a dock this narrow, and the panel would otherwise
                          be the one surface that cannot show it in full. */}
                      <Tip text={`${item.name}\n${item.prompt}`}>
                        <span className="truncate">{item.name}</span>
                      </Tip>
                      {item.queued && <Badge>{S.schedule.queued}</Badge>}
                    </ItemTitle>
                    <Tip text={item.invalidReason ?? line}>
                      <ItemDescription className="truncate text-xs">{line}</ItemDescription>
                    </Tip>
                  </ItemContent>
                  {isOwner && (
                    <ItemActions className="gap-1">
                      <Switch
                        size="sm"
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
              );
            })}
          </ItemGroup>
        )}

        {!searching && <ScheduleSuggestions mode="session" onPick={openAi} />}
      </div>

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

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.schedule.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting !== null ? S.schedule.deleteConfirm(deleting.name) : ""}
            </AlertDialogDescription>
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
