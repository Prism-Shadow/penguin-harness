/**
 * The form that makes or changes a scheduled task: what to do, when, and where. Its file is named
 * after the first two. `lockedSessionId` binds the task to one conversation, which is then only
 * said. Writing is the owner's; a refusal of the server stands under the form.
 *
 * Create can always be pressed, and says what is missing; Save waits for a change. Closing with
 * unsaved edits asks first.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type { ModelInfo, ModelRefDto, SessionInfo } from "@prismshadow/penguin-server/api";
import type {
  ScheduleItem,
  SchedulesResponse,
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
import { itemModelRef, taskFileName, writtenWhen } from "./schedule-upsert";

interface FormState {
  prompt: string;
  when: When;
  target: "new" | "session";
  sessionId: string;
  workspace: string;
  /** Null follows the Project's default. */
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

/**
 * The conversation a task is bound to. All of the Agent's are read when it first opens, or at once
 * for a bound one, whose title it needs; one that is gone is said to be gone, with its short id.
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
      filter={({ sessionId, title }, query) => {
        const q = query.trim().toLowerCase();
        return sessionId.toLowerCase().includes(q) || (title ?? "").toLowerCase().includes(q);
      }}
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

/** A conversation's id, short enough to stand beside a title. */
const sessionIdTag = (sessionId: string): string =>
  sessionId.length <= 16 ? sessionId : `…${sessionId.slice(-8).replace(/^[-_]+/, "")}`;

/** The names an Agent's tasks have, files nobody can read included. */
const namesIn = ({ schedules, invalidFiles }: SchedulesResponse): string[] =>
  [...schedules, ...invalidFiles].map((file) => file.name);

export interface ScheduleFormModalProps {
  open: boolean;
  agentId: string;
  /** The task to change; null makes a new one. */
  editing: ScheduleItem | null;
  lockedSessionId?: string;
  onClose: () => void;
  /** The task as the server keeps it now. */
  onSaved: (saved: ScheduleItem) => void;
}

export function ScheduleFormModal(props: ScheduleFormModalProps) {
  // Mounted only while open, and keyed by the task, so the form starts fresh every time.
  return props.open ? <ScheduleFormDialog key={props.editing?.name ?? ""} {...props} /> : null;
}

/** What would be sent: the fields of the chosen target, and no model for the Project's default. */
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
  const [formError, setFormError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [defaultModel, setDefaultModel] = useState<ModelRefDto | null>(null);
  // The picker names the default, which is known only once the models are read: an untouched form
  // follows.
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
        setTaken(namesIn(res));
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
        setDefaultModel(res.defaultModel ?? null);
      })
      // Without them the form says that the Project's default is used.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId, machineId]);

  const set = (patch: Partial<FormState>) => {
    setFormError((p) => (p ? null : p));
    draft.patch(patch);
  };

  /**
   * Another window or the Agent can have taken the name since the form was opened. The form shows no
   * name to change, so it reads them again and takes the next free one.
   */
  const create = async (projectId: string, body: ScheduleUpsertRequest): Promise<ScheduleItem> => {
    let names = taken;
    for (let retries = 2; ; retries--) {
      const name = taskFileName(form.prompt, form.when.startAt, names);
      try {
        return await api.createSchedule(projectId, agentId, { name, ...body }, machineId);
      } catch (e) {
        const isTaken = e instanceof api.ApiError && e.code === "schedule_exists";
        if (!isTaken || retries === 0) throw e;
        const now = await api.listSchedules(projectId, agentId, machineId).catch(() => null);
        names = [...names, name, ...(now ? namesIn(now) : [])];
      }
    }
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
    const { sessionId, workspace, model } = normalizeForm(form, defaultModel);
    const body: ScheduleUpsertRequest = {
      prompt: form.prompt,
      enabled: editing?.enabled ?? true,
      ...(whenKept && editing !== null ? writtenWhen(editing) : storedWhen(form.when)),
      ...(sessionId ? { sessionId } : {}),
      ...(workspace ? { workspace } : {}),
      ...(model ? { modelId: model.modelId, provider: model.provider } : {}),
    };
    setBusy(true);
    try {
      const saved =
        editing !== null
          ? await api.updateSchedule(projectId, agentId, editing.name, body, machineId)
          : await create(projectId, body);
      toast.success(S.schedule.toastSaved);
      onClose();
      onSaved(saved);
    } catch (e) {
      setFormError(failureNode(e, { what: "a scheduled task could not be saved" }));
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) return null;

  const ids = { target: `${uid}-target`, sessionId: `${uid}-session`, prompt: `${uid}-prompt` };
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

              {lockedSessionId !== undefined ? (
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
                          // A machine's Agent runs its tasks there.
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
