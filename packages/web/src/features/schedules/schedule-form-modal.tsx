/**
 * The create / edit form of a scheduled task, shared by the Agent settings Schedule tab, the
 * chat dock's scheduled-tasks panel and the Session row menu's "Set up manually". startAt /
 * endAt are date-and-time pickers (local time, `YYYY-MM-DDTHH:mm`) converted to ISO 8601 on
 * submit; the "new Session each run" mode can also pick a Model — always a complete (provider,
 * modelId) pair, since provider is never inferred; omitting it entirely follows the Project
 * default — and a Workspace. `lockedSessionId` pins the target to one Session: the target picker becomes
 * a read-only line and the new-Session fields stay hidden. Mutual exclusivity of sessionId
 * with workspace / model is validated server-side.
 *
 * Mounted fresh on every open (like AiCreateModal), so the form starts from its `editing` item
 * or from an empty form each time. Writes are owner-only server-side; a member's submit shows
 * the rejection under the form.
 *
 * A record dialog under the settings commit model: the dialog is one form — the `enabled`
 * checkbox included — that Save / Create writes. The footer verb is live only while what it
 * would send differs from what the dialog opened with and every required field is filled;
 * closing it with unsaved edits (Cancel, Esc, the ×, a press outside) asks first. A required
 * field's error shows once it differs from what the dialog opened with (an untouched one has its
 * asterisk). A rejection from the server lands under the form, and the dialog stays open.
 */
import { useEffect, useState, type ReactNode } from "react";
import type {
  ModelInfo,
  ModelRefDto,
  ScheduleItem,
  ScheduleUpsertRequest,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import { PickerList } from "@prismshadow/penguin-ui";
import {
  Button,
  Checkbox,
  DateTimeField,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldError,
  FormPicker,
  Input,
  Label,
  Select,
  Textarea,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui/primitives";
import * as api from "../../api/endpoints";
import { S } from "../../lib/strings";
import { useProject } from "../../state/project";
import { useAgentLocation } from "../../lib/agent-location";
import { ModelCatalogSelect, sameModelRef } from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-library-workspace/web";
import { itemModelRef } from "./schedule-upsert";
import { failureNode } from "../../lib/failure";

/** ISO → the date-and-time picker's value (local timezone, minute precision); "" when missing/invalid. */
function toLocalInput(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Form state (shared by create/edit): non-null editing means editing that task (name locked). */
interface FormState {
  editing: string | null;
  name: string;
  prompt: string;
  enabled: boolean;
  /** The date-and-time picker's value, `YYYY-MM-DDTHH:mm` (converted to ISO on submit). */
  startAt: string;
  endAt: string;
  period: string;
  target: "new" | "session";
  sessionId: string;
  workspace: string;
  /** Model for the new-Session mode (null = Project default, provider and modelId both omitted). */
  model: ModelRefDto | null;
}

const EMPTY_FORM: FormState = {
  editing: null,
  name: "",
  prompt: "",
  enabled: true,
  startAt: "",
  endAt: "",
  period: "",
  target: "new",
  sessionId: "",
  workspace: "",
  model: null,
};

/** Case-insensitive match of a Session by its title and its id (mirrors filterAgents in agent-handoff.ts). */
function filterSessions(sessions: SessionInfo[], query: string): SessionInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter(
    (s) => s.sessionId.toLowerCase().includes(q) || (s.title ?? "").toLowerCase().includes(q),
  );
}

/**
 * Searchable Session picker for the bind-to-Session mode: the shared FormPicker (same
 * trigger look as ModelCatalogSelect/WorkspaceSelect) whose panel is the shared PickerList (search
 * box + keyboard nav). The Agent's full Session list is fetched once when the picker first
 * opens — un-paged, mirroring how the form one-shots getModels — so search covers every
 * Session rather than only the sidebar's loaded active page. The stored value is still the
 * plain sessionId; the trigger resolves it to the Session's title for display.
 */
function SessionSelect({
  projectId,
  agentId,
  value,
  onChange,
}: {
  projectId: string;
  agentId: string;
  value: string;
  onChange: (sessionId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  /** The machine the Agent lives on: its Sessions are there. */
  const machineId = useAgentLocation();

  // Load lazily on first open, then keep the snapshot; a failed fetch degrades to an empty
  // list (the user can still see the currently-bound id on the trigger and cancel out).
  useEffect(() => {
    if (!open || sessions !== null) return;
    let cancelled = false;
    api
      .listSessions(projectId, agentId, undefined, machineId)
      .then((res) => {
        if (!cancelled) setSessions(res.sessions);
      })
      .catch(() => {
        if (!cancelled) setSessions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, sessions, projectId, agentId]);

  const selected = sessions?.find((s) => s.sessionId === value) ?? null;
  const label = selected
    ? (selected.title ?? S.chat.defaultSessionTitle)
    : value || S.schedule.chooseSession;

  return (
    <FormPicker
      size="sm"
      open={open}
      setOpen={setOpen}
      label={label}
      muted={!value}
      title={value ? `${S.schedule.sessionId}：${value}` : S.schedule.chooseSession}
      titleExtra={selected !== null}
      ariaLabel={S.schedule.chooseSession}
      ariaHaspopup="listbox"
      menuClass="w-80 origin-top-left"
    >
      {sessions === null ? (
        <p className="px-3 py-2 text-xs text-gray-400">{S.common.loading}</p>
      ) : sessions.length === 0 ? (
        <p className="px-3 py-2 text-xs text-gray-400">{S.schedule.sessionEmpty}</p>
      ) : (
        <PickerList
          items={filterSessions(sessions, query)}
          itemKey={(s) => s.sessionId}
          isCurrent={(s) => s.sessionId === value}
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder={S.schedule.sessionSearch}
          emptyText={S.schedule.sessionNoMatch}
          onPick={(s) => {
            onChange(s.sessionId);
            setOpen(false);
          }}
          renderRow={(s) => (
            <>
              <span className="min-w-0 flex-1 truncate text-gray-800 dark:text-gray-200">
                {s.title ?? S.chat.defaultSessionTitle}
              </span>
              <span className="shrink-0 font-mono text-xs text-gray-400 dark:text-gray-500">
                {s.sessionId.slice(-6)}
              </span>
            </>
          )}
        />
      )}
    </FormPicker>
  );
}

export interface ScheduleFormModalProps {
  open: boolean;
  agentId: string;
  /** The task being edited — its fields prefill the form and its name is locked; null creates a new task. */
  editing: ScheduleItem | null;
  /** Pins the target to this Session (see the module header). */
  lockedSessionId?: string;
  onClose: () => void;
  /** After a successful create or update; the dialog has already closed. */
  onSaved: () => void;
}

export function ScheduleFormModal(props: ScheduleFormModalProps) {
  // Mounted only while open, and keyed by the task, so the form starts fresh every time.
  return props.open ? <ScheduleFormDialog key={props.editing?.name ?? ""} {...props} /> : null;
}

/**
 * What Save / Create would send, for the dirty comparison: the name and the other text trimmed,
 * only the fields the chosen target uses, and the Project default model as "no model" (the body
 * omits a model that is the default, so picking it is no change).
 */
function normalizeForm(form: FormState, defaultModel: ModelRefDto | null) {
  return {
    name: form.editing ?? form.name.trim(),
    prompt: form.prompt,
    enabled: form.enabled,
    startAt: form.startAt,
    endAt: form.endAt,
    period: form.period.trim(),
    target: form.target,
    sessionId: form.target === "session" ? form.sessionId.trim() : "",
    workspace: form.target === "new" ? form.workspace.trim() : "",
    model:
      form.target === "new" && form.model !== null && !sameModelRef(defaultModel, form.model)
        ? form.model
        : null,
  };
}

/** The required fields this form leaves empty (none: Save / Create may go). */
function missingFields(form: FormState): Set<"name" | "prompt" | "startAt" | "sessionId"> {
  const missing = new Set<"name" | "prompt" | "startAt" | "sessionId">();
  if (!(form.editing ?? form.name.trim())) missing.add("name");
  if (!form.prompt.trim()) missing.add("prompt");
  if (!form.startAt) missing.add("startAt");
  // sessionId is required in bind-to-Session mode — leaving it blank would silently downgrade to "new Session", changing the user's intended choice.
  if (form.target === "session" && !form.sessionId.trim()) missing.add("sessionId");
  return missing;
}

/** The form as it opens: the edited task's fields, or an empty form — pinned when a Session is locked. */
function initialForm(editing: ScheduleItem | null, lockedSessionId: string | undefined): FormState {
  const pinned =
    lockedSessionId !== undefined ? { target: "session" as const, sessionId: lockedSessionId } : {};
  if (editing === null) return { ...EMPTY_FORM, ...pinned };
  return {
    editing: editing.name,
    name: editing.name,
    prompt: editing.prompt,
    enabled: editing.enabled,
    startAt: toLocalInput(editing.startAt),
    endAt: toLocalInput(editing.endAt),
    period: editing.period ?? "",
    target: editing.sessionId ? "session" : "new",
    sessionId: editing.sessionId ?? "",
    workspace: editing.workspace ?? "",
    // A schedule that follows the Project default stores no model; the default takes its
    // place in the picker once the model list arrives (ModelCatalogSelect has no null state).
    model: itemModelRef(editing),
    ...pinned,
  };
}

function ScheduleFormDialog({
  open,
  agentId,
  editing,
  lockedSessionId,
  onClose,
  onSaved,
}: ScheduleFormModalProps) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  /** The machine the Agent lives on (null: this server): its models, Workspaces and tasks. */
  const machineId = useAgentLocation();
  // A submit rejection that isn't attributable to one field, under the form.
  const [formError, setFormError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // Model dropdown data; a load failure doesn't block the form — falling back to "Project default" is fine.
  const [models, setModels] = useState<ModelInfo[]>([]);
  // The Project default model reference, kept so ModelCatalogSelect can mark it and so the form can
  // treat "the default is selected" as "follow the default" (omit the model from the body).
  const [defaultModel, setDefaultModel] = useState<ModelRefDto | null>(null);
  // A form that follows the default shows the default in the picker (ModelCatalogSelect has no
  // null state) once the model list arrives: the opening values move, and an untouched form
  // follows them.
  const opening = initialForm(editing, lockedSessionId);
  const draft = useFormDraft(
    defaultModel !== null && opening.model === null ? { ...opening, model: defaultModel } : opening,
    { normalize: (f) => normalizeForm(f, defaultModel) },
  );
  const form = draft.draft;
  const requestClose = useGuardedClose(onClose, draft.scope, { locked: busy });
  const missing = missingFields(form);
  // A task that names no model runs on the Project's default: with none, it must name one (the
  // server refuses it too, 400 no_default_model).
  const needsModel =
    form.target === "new" && models.length > 0 && defaultModel === null && form.model === null;
  /** A required field's error, once the field differs from what the dialog opened with. */
  const requiredError = (field: "name" | "prompt" | "startAt" | "sessionId") =>
    missing.has(field) && form[field] !== draft.baseline[field]
      ? S.common.requiredField
      : undefined;

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    api
      .getModels(projectId, machineId)
      .then((res) => {
        if (cancelled) return;
        setModels(res.models);
        // The submit body treats a selected default as "follow the default" and omits it.
        setDefaultModel(res.defaultModel ?? null);
      })
      .catch(() => {
        if (cancelled) return;
        setModels([]);
        setDefaultModel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, machineId]);

  const set = (patch: Partial<FormState>) => {
    setFormError((p) => (p ? null : p));
    draft.patch(patch);
  };

  const submit = async () => {
    if (!projectId || !draft.dirty || missing.size > 0 || needsModel || busy) return;
    setFormError(null);
    const name = form.editing ?? form.name.trim();
    // Empty-string keys are always omitted; target is one of two choices — sessionId is
    // sent only when binding to a Session, and workspace plus the model reference
    // (modelId + provider pair) only when creating a new Session.
    const body: ScheduleUpsertRequest = {
      prompt: form.prompt,
      enabled: form.enabled,
      startAt: new Date(form.startAt).toISOString(),
      ...(form.period.trim() ? { period: form.period.trim() } : {}),
      ...(form.endAt ? { endAt: new Date(form.endAt).toISOString() } : {}),
      ...(form.target === "session" && form.sessionId.trim()
        ? { sessionId: form.sessionId.trim() }
        : {}),
      ...(form.target === "new" && form.workspace.trim()
        ? { workspace: form.workspace.trim() }
        : {}),
      // Model is sent only when it differs from the Project default: selecting the default
      // (or leaving it) means "follow the Project default", stored by omitting the pair —
      // so a later change to the default keeps flowing through.
      ...(form.target === "new" && form.model && !sameModelRef(defaultModel, form.model)
        ? { modelId: form.model.modelId, provider: form.model.provider }
        : {}),
    };
    setBusy(true);
    try {
      if (form.editing !== null) {
        await api.updateSchedule(projectId, agentId, form.editing, body, machineId);
      } else await api.createSchedule(projectId, agentId, { name, ...body }, machineId);
      toastSuccess(S.schedule.toastSaved);
      // Saved: nothing is unsaved, so the dialog closes without asking.
      onClose();
      onSaved();
    } catch (e) {
      // A 400 (validated with the same rules as hand-written files) isn't tied to one field — show it under the form.
      setFormError(failureNode(e, { what: "a scheduled task could not be saved" }));
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) return null;

  return (
    <Dialog open={open} onClose={requestClose}>
      <DialogContent widthClass="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {form.editing !== null ? S.schedule.editTitle(form.editing) : S.schedule.addTitle}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Input
                size="sm"
                label={S.common.name}
                required
                hint={S.schedule.nameHint}
                error={requiredError("name")}
                value={form.name}
                disabled={form.editing !== null}
                onChange={(e) => set({ name: e.target.value })}
                className="font-mono"
                placeholder="daily_report"
                autoComplete="off"
              />
              <Input
                size="sm"
                label={S.schedule.period}
                value={form.period}
                onChange={(e) => set({ period: e.target.value })}
                className="font-mono"
                placeholder={S.schedule.periodPlaceholder}
                autoComplete="off"
              />
              <DateTimeField
                size="sm"
                label={S.schedule.startAt}
                required
                error={requiredError("startAt")}
                value={form.startAt}
                onChange={(startAt) => set({ startAt })}
              />
              <DateTimeField
                size="sm"
                label={S.schedule.endAt}
                value={form.endAt}
                onChange={(endAt) => set({ endAt })}
              />
              {lockedSessionId !== undefined ? (
                // Pinned to one Session: the target is a fact of where the form was opened — shown, not chosen.
                <div>
                  <Label>{S.schedule.target}</Label>
                  <p className="text-xs text-gray-600 dark:text-gray-300">
                    {S.schedule.targetThisSession}
                    <span className="ml-1.5 font-mono text-xs text-gray-400 dark:text-gray-500">
                      {lockedSessionId.slice(-6)}
                    </span>
                  </p>
                </div>
              ) : (
                <>
                  <Select
                    size="sm"
                    label={S.schedule.target}
                    value={form.target}
                    onChange={(e) => set({ target: e.target.value as FormState["target"] })}
                  >
                    <option value="new">{S.schedule.targetNew}</option>
                    <option value="session">{S.schedule.targetSession}</option>
                  </Select>
                  {form.target === "session" ? (
                    // Searchable Session picker (dropdown): the schedule binds to an existing
                    // conversation, and typing its id by hand was both error-prone and unsearchable.
                    <div>
                      <Label required>{S.schedule.sessionId}</Label>
                      <SessionSelect
                        projectId={projectId}
                        agentId={agentId}
                        value={form.sessionId}
                        onChange={(sessionId) => set({ sessionId })}
                      />
                      {requiredError("sessionId") !== undefined && (
                        <FieldError>{requiredError("sessionId")}</FieldError>
                      )}
                    </div>
                  ) : (
                    // New-Session mode: Model and Workspace use the same form-variant pickers as
                    // the Project default-settings dialog (ModelCatalogSelect / WorkspaceSelect), so the
                    // two surfaces read identically.
                    <>
                      <div>
                        <Label>{S.schedule.model}</Label>
                        {models.length > 0 ? (
                          <>
                            <ModelCatalogSelect
                              models={models}
                              value={form.model ?? defaultModel}
                              {...(defaultModel ? { defaultModel } : {})}
                              onChange={(ref) => set({ model: ref })}
                              disabled={busy}
                              variant="form"
                              emptyLabel={S.voice.unbound}
                            />
                            {needsModel && <FieldError>{S.schedule.modelRequired}</FieldError>}
                          </>
                        ) : (
                          <p className="text-xs text-gray-400">{S.schedule.modelDefault}</p>
                        )}
                      </div>
                      <div>
                        <Label>{S.schedule.workspace}</Label>
                        <WorkspaceSelect
                          projectId={projectId}
                          workspace={form.workspace}
                          onChange={(workspace) => set({ workspace })}
                          agentId={agentId}
                          // A machine's Agent runs its tasks there: the Workspace is browsed on it alone.
                          {...(machineId !== null ? { machineId, chooseMachine: false } : {})}
                          variant="form"
                        />
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
            <Textarea
              label={S.schedule.prompt}
              required
              size="sm"
              rows={4}
              error={requiredError("prompt")}
              value={form.prompt}
              onChange={(e) => set({ prompt: e.target.value })}
            />
            <Checkbox
              checked={form.enabled}
              onChange={(on) => set({ enabled: on })}
              label={S.schedule.enabled}
              className="text-gray-600 dark:text-gray-300"
            />
            {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button size="sm" onClick={requestClose}>
            {S.common.cancel}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!draft.dirty || missing.size > 0 || needsModel || busy}
            onClick={() => void submit()}
          >
            {form.editing !== null ? S.common.save : S.common.create}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
