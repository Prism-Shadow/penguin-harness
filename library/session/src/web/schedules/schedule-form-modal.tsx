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
 * switch included — that Save / Create writes. Create is always pressable (the kit's Forms
 * pattern): pressing it checks the whole form, puts each error under its field with what to
 * type, and moves the caret to the first; after that each field is rechecked as it changes.
 * Save on an edit waits for a change, since an unchanged task has nothing to write. The checks
 * are the server's own rules: the required fields, an id's characters, a `30m` / `12h` / `7d`
 * period of at least five minutes, a model where the Project has no default. Closing it with
 * unsaved edits (Cancel, Esc, the ×, a press outside) asks first. A rejection from the
 * server lands under the form, and the dialog stays open.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type { ModelInfo, ModelRefDto, SessionInfo } from "@prismshadow/penguin-server/api";
import type {
  ScheduleItem,
  ScheduleUpsertRequest,
} from "@prismshadow/penguin-library-session/schedules";
import { CircleAlertIcon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Button,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  Textarea,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ModelCatalogSelect,
  S,
  failureNode,
  sameModelRef,
  useAgentLocation,
  useProject,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-library-workspace/web";
import { itemModelRef } from "./schedule-upsert";

/** ISO → the date-and-time picker's value (local timezone, minute precision); "" when missing/invalid. */
function toLocalInput(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The server's name rule (core isValidId): letters, digits, `_` and `-`. */
const NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * Whether a typed period is one the server takes (schedule-file.ts parsePeriod and
 * MIN_PERIOD_MS, not imported: that module brings the TOML parser into the page).
 */
function validPeriod(raw: string): boolean {
  const m = /^(\d+)([mhd])$/.exec(raw.trim());
  if (!m) return false;
  const minutes = Number(m[1]) * (m[2] === "m" ? 1 : m[2] === "h" ? 60 : 1440);
  return minutes >= 5;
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
 * Searchable Session picker for the bind-to-Session mode: a kit Combobox whose trigger reads like
 * the other form pickers and whose popup holds the search box. The Agent's full Session list is
 * fetched once, when the picker first opens or as soon as a bound id needs its title — un-paged,
 * mirroring how the form one-shots getModels — so search covers every Session rather than only
 * the sidebar's loaded active page. The stored value is still the plain sessionId; the trigger
 * resolves it to the chat's title with the id's last six characters beside it, as the list rows
 * show them, and names an id that resolves to no chat as gone rather than printing it bare.
 */
function SessionSelect({
  id,
  projectId,
  agentId,
  value,
  invalid,
  onChange,
}: {
  id: string;
  projectId: string;
  agentId: string;
  value: string;
  invalid: boolean;
  onChange: (sessionId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  /** The machine the Agent lives on: its Sessions are there. */
  const machineId = useAgentLocation();

  // Load on first open, or at once when a bound id needs its title on the trigger; then keep the
  // snapshot. A failed fetch degrades to an empty list (the trigger then names the id as gone,
  // with its short form, and the user can pick another or cancel out).
  const needed = open || value !== "";
  useEffect(() => {
    if (!needed || sessions !== null) return;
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
  }, [needed, sessions, projectId, agentId]);

  const selected = sessions?.find((s) => s.sessionId === value) ?? null;
  // Title in ink, or (while the list loads, or for an id that names no chat any more) a muted
  // word; never the bare id.
  const title =
    value === ""
      ? S.schedule.chooseSession
      : selected
        ? (selected.title ?? S.chat.defaultSessionTitle)
        : sessions === null
          ? S.common.loading
          : S.schedule.sessionMissing;

  return (
    <Combobox<SessionInfo>
      items={sessions ?? []}
      value={selected}
      open={open}
      onOpenChange={(next) => setOpen(next)}
      onValueChange={(s) => {
        if (s !== null) onChange(s.sessionId);
      }}
      itemToStringLabel={(s) => s.title ?? S.chat.defaultSessionTitle}
      isItemEqualToValue={(a, b) => a.sessionId === b.sessionId}
      // Matches the title and the id, case-insensitively (mirrors filterAgents in agent-handoff.ts).
      filter={(s, query) => filterSessions([s], query).length > 0}
    >
      <ComboboxTrigger
        id={id}
        aria-label={S.schedule.chooseSession}
        aria-invalid={invalid || undefined}
        render={
          <Button
            variant="outline"
            className="w-full justify-between font-normal data-[empty=true]:text-muted-foreground"
            data-empty={!value}
          />
        }
      >
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span
            className={cn("min-w-0 truncate", value !== "" && !selected && "text-muted-foreground")}
          >
            {title}
          </span>
          {/* The id only tells an untitled (or vanished) chat apart; a titled one is its title. */}
          {value !== "" && !selected?.title && (
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              {sessionIdTag(value)}
            </span>
          )}
        </span>
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxInput showTrigger={false} placeholder={S.schedule.sessionSearch} />
        <ComboboxEmpty>
          {sessions === null
            ? S.common.loading
            : sessions.length === 0
              ? S.schedule.sessionEmpty
              : S.schedule.sessionNoMatch}
        </ComboboxEmpty>
        <ComboboxList>
          {(s: SessionInfo) => (
            <ComboboxItem key={s.sessionId} value={s}>
              <span className="min-w-0 flex-1 truncate">
                {s.title ?? S.chat.defaultSessionTitle}
              </span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {sessionIdTag(s.sessionId)}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/**
 * A chat id short enough to read beside a title: the whole id up to 16 characters
 * ('s-link-check'), else an ellipsis and its last 8 ('…7d2e41c8'). Never a cut that starts
 * mid-word on a '-' or '_'.
 */
export function sessionIdTag(sessionId: string): string {
  if (sessionId.length <= 16) return sessionId;
  const tail = sessionId.slice(-8).replace(/^[-_]+/, "");
  return `…${tail}`;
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
  const uid = useId();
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
  // Checked on Create or Save (the kit's Forms pattern); after the first press, as fields change.
  const [submitted, setSubmitted] = useState(false);
  const requiredText: Record<"name" | "prompt" | "startAt" | "sessionId", string> = {
    name: S.schedule.nameRequired,
    prompt: S.schedule.promptRequired,
    startAt: S.schedule.startRequired,
    sessionId: S.schedule.sessionRequired,
  };
  /** A required field's error, once Create or Save has been pressed. */
  const requiredError = (field: "name" | "prompt" | "startAt" | "sessionId") =>
    submitted && missing.has(field) ? requiredText[field] : undefined;
  // Typed values the server would refuse.
  const nameInvalid =
    form.editing === null && form.name.trim() !== "" && !NAME_PATTERN.test(form.name.trim());
  const periodInvalid = form.period.trim() !== "" && !validPeriod(form.period);
  const blocked = missing.size > 0 || needsModel || nameInvalid || periodInvalid;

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
    if (!projectId || busy) return;
    // An edit that changes nothing has nothing to write.
    if (form.editing !== null && !draft.dirty) return;
    setSubmitted(true);
    if (blocked) {
      // The fields mark themselves invalid on this render; put the caret in the first.
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>('[data-slot="dialog-content"] [aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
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
      toast.success(S.schedule.toastSaved);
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

  const ids = {
    name: `${uid}-name`,
    period: `${uid}-period`,
    startAt: `${uid}-start`,
    endAt: `${uid}-end`,
    target: `${uid}-target`,
    sessionId: `${uid}-session`,
    prompt: `${uid}-prompt`,
    enabled: `${uid}-enabled`,
  };
  const nameError =
    requiredError("name") ?? (submitted && nameInvalid ? S.schedule.nameInvalid : undefined);
  const periodError = submitted && periodInvalid ? S.schedule.periodInvalid : undefined;
  const modelError = submitted && needsModel;
  const startError = requiredError("startAt");
  const sessionError = requiredError("sessionId");
  const promptError = requiredError("prompt");
  const targetItems = [
    { value: "new", label: S.schedule.targetNew },
    { value: "session", label: S.schedule.targetSession },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {form.editing !== null ? S.schedule.editTitle(form.editing) : S.schedule.addTitle}
          </DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogBody>
            <FieldGroup>
              {/* What it is: the file name, then the prompt it sends. Each rule is in a hint
                under its field, as in every other form dialog. */}
              <Field data-invalid={nameError !== undefined || undefined}>
                <FieldLabel htmlFor={ids.name}>{S.common.name}</FieldLabel>
                <Input
                  id={ids.name}
                  required
                  aria-invalid={nameError !== undefined || undefined}
                  aria-describedby={`${ids.name}-hint`}
                  value={form.name}
                  disabled={form.editing !== null}
                  onChange={(e) => set({ name: e.target.value })}
                  className="font-mono"
                  placeholder="daily_report"
                  autoComplete="off"
                />
                <FieldDescription id={`${ids.name}-hint`}>{S.schedule.nameHint}</FieldDescription>
                {nameError !== undefined && <FieldError>{nameError}</FieldError>}
              </Field>
              <Field data-invalid={promptError !== undefined || undefined}>
                <FieldLabel htmlFor={ids.prompt}>{S.schedule.prompt}</FieldLabel>
                <Textarea
                  id={ids.prompt}
                  required
                  rows={4}
                  aria-invalid={promptError !== undefined || undefined}
                  value={form.prompt}
                  onChange={(e) => set({ prompt: e.target.value })}
                />
                {promptError !== undefined && <FieldError>{promptError}</FieldError>}
              </Field>

              <FieldSeparator />

              {/* When it fires. */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field data-invalid={startError !== undefined || undefined}>
                  <FieldLabel htmlFor={ids.startAt}>{S.schedule.startAt}</FieldLabel>
                  <DatePicker
                    mode="datetime"
                    id={ids.startAt}
                    required
                    aria-invalid={startError !== undefined || undefined}
                    value={form.startAt}
                    onValueChange={(startAt) => set({ startAt })}
                  />
                  {startError !== undefined && <FieldError>{startError}</FieldError>}
                </Field>
                <Field>
                  <FieldLabel htmlFor={ids.endAt} optional>
                    {S.schedule.endAt}
                  </FieldLabel>
                  <DatePicker
                    mode="datetime"
                    id={ids.endAt}
                    value={form.endAt}
                    onValueChange={(endAt) => set({ endAt })}
                  />
                </Field>
              </div>
              <Field data-invalid={periodError !== undefined || undefined}>
                <FieldLabel htmlFor={ids.period} optional>
                  {S.schedule.period}
                </FieldLabel>
                <Input
                  id={ids.period}
                  aria-describedby={`${ids.period}-hint`}
                  aria-invalid={periodError !== undefined || undefined}
                  value={form.period}
                  onChange={(e) => set({ period: e.target.value })}
                  className="font-mono"
                  placeholder="1d"
                  autoComplete="off"
                />
                <FieldDescription id={`${ids.period}-hint`}>
                  {S.schedule.periodPlaceholder}
                </FieldDescription>
                {periodError !== undefined && <FieldError>{periodError}</FieldError>}
              </Field>

              <FieldSeparator />

              {/* Where it runs. */}
              {lockedSessionId !== undefined ? (
                // Pinned to one Session: the target is a fact of where the form was opened — shown, not chosen.
                <Field>
                  <FieldLabel>{S.schedule.target}</FieldLabel>
                  <FieldDescription>
                    {S.schedule.targetThisSession}
                    <span className="ml-1.5 font-mono">{sessionIdTag(lockedSessionId)}</span>
                  </FieldDescription>
                </Field>
              ) : (
                <>
                  <Field>
                    <FieldLabel htmlFor={ids.target}>{S.schedule.target}</FieldLabel>
                    <Select
                      items={targetItems}
                      value={form.target}
                      onValueChange={(target) => {
                        if (target !== null) set({ target: target as FormState["target"] });
                      }}
                    >
                      <SelectTrigger id={ids.target} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {targetItems.map((t) => (
                          <SelectItem key={t.value} value={t.value}>
                            {t.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  {form.target === "session" ? (
                    // Searchable Session picker: the schedule binds to an existing conversation,
                    // and typing its id by hand was both error-prone and unsearchable.
                    <Field data-invalid={sessionError !== undefined || undefined}>
                      <FieldLabel htmlFor={ids.sessionId}>{S.schedule.sessionId}</FieldLabel>
                      <SessionSelect
                        id={ids.sessionId}
                        projectId={projectId}
                        agentId={agentId}
                        value={form.sessionId}
                        invalid={sessionError !== undefined}
                        onChange={(sessionId) => set({ sessionId })}
                      />
                      {sessionError !== undefined && <FieldError>{sessionError}</FieldError>}
                    </Field>
                  ) : (
                    // New-Session mode: Model and Workspace use the same form-variant pickers as
                    // the Project default-settings dialog (ModelCatalogSelect / WorkspaceSelect).
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field data-invalid={modelError || undefined}>
                        <FieldLabel>{S.schedule.model}</FieldLabel>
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
                            {modelError && <FieldError>{S.schedule.modelRequired}</FieldError>}
                          </>
                        ) : (
                          <FieldDescription>{S.schedule.modelDefault}</FieldDescription>
                        )}
                      </Field>
                      <Field>
                        <FieldLabel>{S.schedule.workspace}</FieldLabel>
                        <WorkspaceSelect
                          projectId={projectId}
                          workspace={form.workspace}
                          onChange={(workspace) => set({ workspace })}
                          agentId={agentId}
                          // A machine's Agent runs its tasks there: the Workspace is browsed on it alone.
                          {...(machineId !== null ? { machineId, chooseMachine: false } : {})}
                          variant="form"
                        />
                      </Field>
                    </div>
                  )}
                </>
              )}
              {/* A switch, as the task's row on the list: one control for one setting. */}
              <Field orientation="horizontal">
                <FieldLabel htmlFor={ids.enabled} className="flex-1">
                  {S.schedule.enabled}
                </FieldLabel>
                <Switch
                  id={ids.enabled}
                  checked={form.enabled}
                  onCheckedChange={(on) => set({ enabled: on })}
                />
              </Field>
              {formError && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
            </FieldGroup>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {/* Create is always pressable: pressing it says what is missing. Save waits for a
                change, since an unchanged task has nothing to write. */}
            <Button type="submit" disabled={busy || (form.editing !== null && !draft.dirty)}>
              {busy && <Spinner data-icon="inline-start" />}
              {form.editing !== null ? S.common.save : S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
