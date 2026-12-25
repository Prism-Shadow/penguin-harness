/**
 * Agent settings page "Schedule" tab over agent_state/schedule/*.toml, composed as a settings
 * page: the enable switch as a settings row and the template Alert, then the tasks with the
 * create button (ScheduleCreate) beside their heading, drawn as in the chat's own panel
 * (ScheduleRow). With no task, the everyday-schedule suggestions stand in their place; files that
 * failed to parse are a destructive Alert under the list; the prompt FieldSet closes the tab.
 * Readable by any member; toggle/edit/delete are owner-only — PUT has whole-file
 * replace semantics, so toggling also resends every field and only flips `enabled`.
 *
 * Prompt-injection controls (usePromptInjection): the schedules.enabled switch, the
 * {{SCHEDULES}}-placeholder alert and the editable schedules.prompt section, mirroring the
 * Memory tab — owner-only, like the list edits. The prompt teaches the model to manage
 * task files itself; the toggle never stops the server from firing configured tasks.
 */
import { useCallback, useEffect, useState } from "react";
import type {
  ScheduleItem,
  SchedulesResponse,
} from "@prismshadow/penguin-library-session/schedules";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  InsetGroupContent,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import { toastSuccess } from "@prismshadow/penguin-ui";

import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useProject,
  useAgentLocation,
  useAgentsOn,
  toastApiError,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";
import {
  AiCreateModal,
  ScheduleCreate,
  ScheduleFormModal,
  ScheduleRow,
  ScheduleSuggestions,
  scheduleExamples,
  taskTitle,
  toggleBody,
} from "@prismshadow/penguin-web/internal-hub";
import { ConfirmDialog, HelpFold, Loading } from "./kit-parts";
import { usePromptInjection } from "./prompt-injection-controls";
import { useAgentListReload } from "./use-agent-list-reload";

export function SchedulesTab({
  agentId,
  onConfigChanged,
}: {
  agentId: string;
  /** Config writes (toggle / prompt / placeholder insert) happen here directly, so the settings page must refetch its own copy — otherwise a later Prompt-tab save from stale data would silently revert them. */
  onConfigChanged?: () => void;
}) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  /** The machine the Agent lives on (null: this server), and the Agents that server runs. */
  const machineId = useAgentLocation();
  const agents = useAgentsOn(machineId);
  const reloadAgents = useAgentListReload(machineId);
  // Prompt-injection controls follow the tab's existing gate: owner-only edits.
  const { applyConfig, toggleCard, alertStrip, promptSection } = usePromptInjection({
    agentId,
    feature: "schedules",
    strings: S.schedule.injection,
    canEdit: isOwner,
    onConfigChanged,
  });

  const [data, setData] = useState<SchedulesResponse | null>(null);
  // Tab-level error is only the initial list load failure; row/edit actions report via toast.
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  // Form dialog: non-null means open (editing that row, or null for a new task).
  const [form, setForm] = useState<{ editing: ScheduleItem | null } | null>(null);
  // AI dialog: non-null means open, seeded with a suggestion's prompt or nothing.
  const [ai, setAi] = useState<{ initial: string } | null>(null);
  // The task pending deletion confirmation (non-null shows the confirm modal).
  const [deleting, setDeleting] = useState<ScheduleItem | null>(null);

  // A read after a change refreshes in place: the table on screen stays until the answer
  // replaces it, so a toggle or a delete never drops the tab back to its wait.
  const load = useCallback(async () => {
    if (!projectId || !agentId) return;
    try {
      // The injection controls' state loads in parallel with the tab's own table.
      const [schedules, configView] = await Promise.all([
        api.listSchedules(projectId, agentId, machineId),
        api.getAgentConfig(projectId, agentId, machineId),
      ]);
      setData(schedules);
      applyConfig(configView.config);
      setFailed(null);
    } catch (e) {
      setFailed({ cause: e });
    }
  }, [projectId, agentId, machineId, applyConfig]);

  useEffect(() => {
    setFailed(null);
    void load();
  }, [load]);

  /** After a create, update or delete: the table, and the agent card's schedule count. */
  const changed = () => {
    void load();
    void reloadAgents();
  };

  /** Toggle: whole-file-replace semantics — resend original fields, only flip enabled. */
  const toggle = async (item: ScheduleItem) => {
    if (!projectId) return;
    setBusy(true);
    try {
      const saved = await api.updateSchedule(
        projectId,
        agentId,
        item.name,
        toggleBody(item, !item.enabled),
        machineId,
      );
      // The answer is the row's: the read after it may fail and leave the table as it stands.
      setData(
        (now) =>
          now && {
            ...now,
            schedules: now.schedules.map((one) => (one.name === saved.name ? saved : one)),
          },
      );
      toastSuccess(item.enabled ? S.schedule.toastDisabled : S.schedule.toastEnabled);
      await load();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  /** Confirm modal's "Confirm": closes the modal after deletion; if the deleted task is currently being edited, close the form too. */
  const confirmRemove = async () => {
    if (!projectId || deleting === null) return;
    setBusy(true);
    try {
      await api.deleteSchedule(projectId, agentId, deleting.name, machineId);
      setData(
        (now) =>
          now && { ...now, schedules: now.schedules.filter((one) => one.name !== deleting.name) },
      );
      if (form?.editing?.name === deleting.name) setForm(null);
      changed();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  if (!projectId) return null;

  const schedules = data?.schedules ?? [];
  const invalidFiles = data?.invalidFiles ?? [];
  const openAi = (initial: string) => setAi({ initial });

  return (
    <div className="flex flex-col gap-6">
      {/* Tab-level description: the tab bar carries the title, so there is none to anchor a "?" to. */}
      <HelpFold label={S.agent.tabSchedules}>
        {S.schedule.desc}
        {!isOwner && <span className="mt-1.5 block">{S.schedule.readOnlyHint}</span>}
      </HelpFold>

      {failed !== null && (
        <ReadFailed
          title={data === null ? S.readFailed.schedules : S.readFailed.stale}
          cause={failed.cause}
          context={{ what: "an Agent's schedules could not be loaded" }}
          onRetry={load}
        />
      )}
      {data === null ? (
        failed === null && <Loading rows={4} />
      ) : (
        <>
          {toggleCard}
          {alertStrip}

          <Section>
            <SectionHeader>
              <SectionTitle render={<h2 />} className="gap-2">
                {S.schedule.panelTitle}
                {schedules.length > 0 && (
                  <Badge variant="secondary" className="tabular-nums">
                    {schedules.length}
                  </Badge>
                )}
              </SectionTitle>
              {/* The AI path and the form side by side; a member, who cannot write files here,
                  gets the AI button alone — asking the agent is a message, not a write. */}
              <SectionAction>
                <ScheduleCreate
                  onAi={() => openAi("")}
                  {...(isOwner ? { onManual: () => setForm({ editing: null }) } : {})}
                />
              </SectionAction>
            </SectionHeader>
            <SectionContent className="flex flex-col gap-4">
              {schedules.length === 0 ? (
                // Nothing yet: the everyday schedules, each opening the AI dialog with its prompt filled in.
                <ScheduleSuggestions mode="agent" onPick={openAi} />
              ) : (
                <InsetGroupContent aria-label={S.schedule.panelTitle}>
                  {schedules.map((item) => (
                    <ScheduleRow
                      key={item.name}
                      item={item}
                      owner={isOwner}
                      busy={busy}
                      onToggle={() => void toggle(item)}
                      onEdit={() => setForm({ editing: item })}
                      onDelete={() => setDeleting(item)}
                    />
                  ))}
                </InsetGroupContent>
              )}

              {invalidFiles.length > 0 && (
                <Alert variant="destructive">
                  <TriangleAlertIcon aria-hidden />
                  <AlertTitle>{S.schedule.invalidFiles}</AlertTitle>
                  <AlertDescription>
                    <ul className="flex flex-col gap-1 font-mono text-xs">
                      {invalidFiles.map((f) => (
                        <li key={f.name} className="break-all">
                          {f.name}: {f.error}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
            </SectionContent>
          </Section>

          {promptSection}
        </>
      )}

      {/* Shared create/edit form (a row menu's Edit reuses it with the row prefilled). */}
      <ScheduleFormModal
        open={form !== null}
        agentId={agentId}
        editing={form?.editing ?? null}
        onClose={() => setForm(null)}
        onSaved={(saved) => {
          // As with the switch: the answer is the row's, at once.
          setData(
            (now) =>
              now && {
                ...now,
                schedules: now.schedules.some((one) => one.name === saved.name)
                  ? now.schedules.map((one) => (one.name === saved.name ? saved : one))
                  : [...now.schedules, saved],
              },
          );
          changed();
        }}
      />

      {/* "Create with AI": the task is described to the Project's default agent in a new
          conversation, with the tail naming this agent as the one the task is created for. */}
      <AiCreateModal
        open={ai !== null}
        onClose={() => setAi(null)}
        title={S.schedule.aiCreateTitle}
        description={S.schedule.aiCreateDesc}
        initialValue={ai?.initial ?? ""}
        examples={scheduleExamples("agent")}
        tail={S.schedule.aiCreateTail(agentId)}
        agents={agents}
        machineId={machineId}
      />

      {/* Delete confirmation, the same pattern as Vault / Agent deletion. */}
      <ConfirmDialog
        open={deleting !== null}
        title={S.schedule.deleteTitle}
        busy={busy}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmRemove()}
        confirmLabel={S.common.delete}
      >
        {deleting !== null ? S.schedule.deleteConfirm(taskTitle(deleting)) : ""}
      </ConfirmDialog>
    </div>
  );
}
