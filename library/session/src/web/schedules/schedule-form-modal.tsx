/**
 * The create / edit form of a scheduled task, shared by the Agent settings Schedule tab and the
 * chat dock's scheduled-tasks panel. It asks three things in the order a person thinks of them:
 * what to do, when (`WhenField`, which ends with the next run in words), and where. The file's
 * name is made from the first two (`taskFileName`), so nobody has to think of one. The "new
 * Session each run" mode can also pick a Model — always a complete (provider, modelId) pair, since
 * provider is never inferred; omitting it entirely follows the Project default — and a Workspace.
 * `lockedSessionId` pins the target to one Session: the target is then a line that names the
 * conversation. Mutual exclusivity of sessionId with workspace / model is validated server-side.
 *
 * Mounted fresh on every open (like AiCreateModal), so the form starts from its `editing` item
 * or from a daily task each time. Writes are owner-only server-side; a member's submit shows
 * the rejection under the form. Whether a task is on is its row's own switch: a new one is.
 *
 * A record dialog under the settings commit model: the dialog is one form that Save / Create
 * writes. Create is always pressable (the kit's Forms pattern): pressing it checks the whole form,
 * puts each error under its field with what to do, and moves the caret to the first; after that
 * each field is rechecked as it changes. Save on an edit waits for a change, since an unchanged
 * task has nothing to write. Closing it with unsaved edits (Cancel, Esc, the ×, a press outside)
 * asks first. A rejection from the server lands under the form, and the dialog stays open.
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Skeleton,
  Textarea,
  cn,
  toast,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ModelCatalogSelect,
  S,
  WhenField,
  failureNode,
  sameModelRef,
  useAgentLocation,
  useProject,
  focusFirstInvalid,
  storedWhen,
  useSessionTitle,
  whenOf,
  whenProblem,
  withRepeat,
  type When,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceSelect } from "@prismshadow/penguin-library-workspace/web";
import { itemModelRef, taskFileName } from "./schedule-upsert";

interface FormState {
  prompt: string;
  when: When;
  target: "new" | "session";
  sessionId: string;
  workspace: string;
  /** Model for the new-Session mode (null = Project default, provider and modelId both omitted). */
  model: ModelRefDto | null;
}

/** What most tasks are: every morning. */
const newForm = (): FormState => ({
  prompt: "",
  when: withRepeat(
    { startAt: "", period: "", days: [], endAt: "" },
    { repeat: "daily" },
    new Date(),
  ),
  target: "new",
  sessionId: "",
  workspace: "",
  model: null,
});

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
  /** The task as the server keeps it now. */
  onSaved: (saved: ScheduleItem) => void;
}

export function ScheduleFormModal(props: ScheduleFormModalProps) {
  // Mounted only while open, and keyed by the task, so the form starts fresh every time.
  return props.open ? <ScheduleFormDialog key={props.editing?.name ?? ""} {...props} /> : null;
}

/**
 * What Save / Create would send, for the dirty comparison:
 * only the fields the chosen target uses, and the Project default model as "no model" (the body
 * omits a model that is the default, so picking it is no change).
 */
function normalizeForm(form: FormState, defaultModel: ModelRefDto | null) {
  return {
    prompt: form.prompt,
    when: form.when,
    target: form.target,
    sessionId: form.target === "session" ? form.sessionId.trim() : "",
    workspace: form.target === "new" ? form.workspace.trim() : "",
    model:
      form.target === "new" && form.model !== null && !sameModelRef(defaultModel, form.model)
        ? form.model
        : null,
  };
}

/** The form as it opens: the edited task's fields, or a new daily task — pinned when a Session is locked. */
function initialForm(editing: ScheduleItem | null, lockedSessionId: string | undefined): FormState {
  const pinned =
    lockedSessionId !== undefined ? { target: "session" as const, sessionId: lockedSessionId } : {};
  if (editing === null) return { ...newForm(), ...pinned };
  return {
    prompt: editing.prompt,
    when: whenOf(editing),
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
  const promptMissing = form.prompt.trim() === "";
  // Left blank, a bound task would quietly become one that opens a new chat each time.
  const sessionMissing = form.target === "session" && form.sessionId.trim() === "";
  // An edit that leaves the time alone sends it back as it was written.
  const whenKept =
    editing !== null && JSON.stringify(form.when) === JSON.stringify(whenOf(editing));
  const whenWrong = !whenKept && whenProblem(form.when, new Date()) !== undefined;
  const chat = useSessionTitle(lockedSessionId, projectId);
  // A task that names no model runs on the Project's default: with none, it must name one (the
  // server refuses it too, 400 no_default_model).
  const needsModel =
    form.target === "new" && models.length > 0 && defaultModel === null && form.model === null;
  // Checked on Create or Save (the kit's Forms pattern); after the first press, as fields change.
  const [submitted, setSubmitted] = useState(false);
  const blocked = promptMissing || sessionMissing || whenWrong || needsModel;

  // The names in use, and whether the Agent's server knows days of the week. This server is as new
  // as the app it serves; a machine may be older, so until it says so (or when the read fails) the
  // form offers none.
  const [taken, setTaken] = useState<readonly string[]>([]);
  const [daysKnown, setDaysKnown] = useState(machineId === null);
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    api
      .listSchedules(projectId, agentId, machineId)
      .then((res) => {
        if (cancelled) return;
        setTaken([...res.schedules, ...res.invalidFiles].map((file) => file.name));
        setDaysKnown(res.knowsDays === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId]);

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
    if (editing !== null && !draft.dirty) return;
    setSubmitted(true);
    if (blocked) {
      // The fields mark themselves invalid on this render; put the caret in the first.
      focusFirstInvalid();
      return;
    }
    setFormError(null);
    // Empty-string keys are always omitted; target is one of two choices — sessionId is
    // sent only when binding to a Session, and workspace plus the model reference
    // (modelId + provider pair) only when creating a new Session.
    const body: ScheduleUpsertRequest = {
      prompt: form.prompt,
      enabled: editing?.enabled ?? true,
      ...(whenKept && editing !== null
        ? {
            startAt: editing.startAt,
            ...(editing.period !== undefined ? { period: editing.period } : {}),
            ...(editing.days !== undefined ? { days: editing.days } : {}),
            ...(editing.endAt !== undefined ? { endAt: editing.endAt } : {}),
          }
        : storedWhen(form.when)),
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
      const saved =
        editing !== null
          ? await api.updateSchedule(projectId, agentId, editing.name, body, machineId)
          : await api.createSchedule(
              projectId,
              agentId,
              { name: taskFileName(form.prompt, form.when.startAt, taken), ...body },
              machineId,
            );
      toast.success(S.schedule.toastSaved);
      // Saved: nothing is unsaved, so the dialog closes without asking.
      onClose();
      onSaved(saved);
    } catch (e) {
      // A 400 (validated with the same rules as hand-written files) isn't tied to one field — show it under the form.
      setFormError(failureNode(e, { what: "a scheduled task could not be saved" }));
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) return null;

  const ids = {
    target: `${uid}-target`,
    sessionId: `${uid}-session`,
    prompt: `${uid}-prompt`,
  };
  const modelError = submitted && needsModel;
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
      {/* Another repeat has other fields: the top edge stays and only the lower one moves. */}
      <DialogContent placement="top" className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing !== null ? S.schedule.editTitle : S.schedule.addTitle}</DialogTitle>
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
              <Field data-invalid={(submitted && promptMissing) || undefined}>
                <FieldLabel htmlFor={ids.prompt}>{S.schedule.prompt}</FieldLabel>
                <Textarea
                  id={ids.prompt}
                  required
                  rows={3}
                  aria-invalid={(submitted && promptMissing) || undefined}
                  placeholder={S.schedule.promptPlaceholder}
                  value={form.prompt}
                  onChange={(e) => set({ prompt: e.target.value })}
                />
                {submitted && promptMissing && <FieldError>{S.schedule.promptRequired}</FieldError>}
              </Field>

              <WhenField
                value={form.when}
                onValueChange={(when) => set({ when })}
                daysKnown={daysKnown}
                checked={submitted && !whenKept}
              />

              {/* Where it runs. */}
              {lockedSessionId !== undefined ? (
                // Pinned to one Session: the target is a fact of where the form was opened — shown, not chosen.
                chat === undefined ? (
                  <Skeleton className="w-fit">
                    <FieldDescription>{S.schedule.targetThisSession}</FieldDescription>
                  </Skeleton>
                ) : (
                  <FieldDescription>
                    {chat ? S.schedule.targetFact(chat) : S.schedule.targetThisSession}
                  </FieldDescription>
                )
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
                    <Field data-invalid={(submitted && sessionMissing) || undefined}>
                      <FieldLabel htmlFor={ids.sessionId}>{S.schedule.sessionId}</FieldLabel>
                      <SessionSelect
                        id={ids.sessionId}
                        projectId={projectId}
                        agentId={agentId}
                        value={form.sessionId}
                        invalid={submitted && sessionMissing}
                        onChange={(sessionId) => set({ sessionId })}
                      />
                      {submitted && sessionMissing && (
                        <FieldError>{S.schedule.sessionRequired}</FieldError>
                      )}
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
            </FieldGroup>
          </DialogBody>
          {/* Over the button that asked, in sight wherever the fields are scrolled to. */}
          {formError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {/* Create is always pressable: pressing it says what is missing. Save waits for a
                change, since an unchanged task has nothing to write. */}
            <Button type="submit" disabled={busy || (editing !== null && !draft.dirty)}>
              {busy && <Spinner data-icon="inline-start" />}
              {editing !== null ? S.common.save : S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
