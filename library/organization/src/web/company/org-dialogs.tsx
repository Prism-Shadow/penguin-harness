/**
 * Organization dialogs, invoked from the sidebar's organization switcher (and the empty
 * landing): create an organization — display name (the id is made from it, or written under
 * Details), a one-sentence mission, the Project it belongs to
 * when the user has several, the model its sessions run on (the Project default unless
 * chosen), the company workspace (the organization's own directory unless one is picked) and
 * the CEO's monthly budget, which is the whole company's and is typed in the currency the
 * reader reads money in but stored in USD — and an organization's
 * settings: name, mission, model, workspace, timezone, working language, approval mode, pause /
 * resume, and delete. Pause / resume writes its own PATCH the moment it is clicked; everything
 * else is a draft until Save, which is live once a field differs from what is stored and none
 * of the required ones is empty. Closing the settings with unsaved edits asks first.
 *
 * Deleting is the Project owner's, confirmed by typing the id. The organization goes to the
 * Project's trash, and by default its employees' Agents go with it for good: the confirmation
 * reads the Agent list afresh when it opens and names the Agents that would be deleted and the
 * ones kept (built in, or employed by another organization too), and a checkbox, on by default,
 * keeps them all instead. Until that list has arrived nothing is armed; if it cannot be read,
 * the checkbox stays off (the organization alone can still go) and the read can be retried.
 * The request names the Agents the confirmation listed, and the server deletes no other — one
 * hired meanwhile is kept, and the toast names whoever was kept against the list and why. While
 * another organization's chart cannot be read, the confirmation says so and keeps everyone, as
 * the server does. While the delete runs the confirmation cannot be closed; when its answer
 * fails, the organization is read again, and if it is gone the dialog leaves it as a delete
 * does. Afterwards the Agent list is read again, as it
 * is after a create, a hire or a leave: every employment mark the shell shows — the Agents
 * page's delete button, the sidebar's grouping, the pickers — comes from that list.
 *
 * What the create dialog holds is kept as a draft (org-draft.ts) per user and Project, so an
 * accidental close, a reload or a switch back to development mode does not cost the mission
 * someone spent minutes writing; it is restored on reopen and dropped on a successful create
 * or an explicit "clear draft". A caller that opens the dialog from a proposal (the empty
 * landing's cards) passes that proposal as `initial`: it fills the name and the mission over
 * whatever the draft held, and is then written through to the draft exactly as typed text is.
 *
 * Failures stay inside the dialog: a rejected id lands under the id field, anything else in
 * a strip above the footer, and a settings load that fails offers its retry in place — the
 * fields never sit disabled behind a toast that has already gone.
 *
 * `useOrganizationCreated` is the other half of creating one: what every host of the create
 * dialog does once it succeeds — adopt the organization as the shell's current one, then open
 * where the creation leads.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import type { AgentsResponse, ModelRefDto, ModelsResponse } from "@prismshadow/penguin-server/api";
import type {
  OrgApprovalMode,
  OrgLanguage,
  OrganizationCreateRequest,
  OrganizationDetail,
  OrganizationPatchRequest,
  OrganizationSettings,
} from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
  Input,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
  toast,
} from "@prismshadow/penguin-kit";
import { BotIcon, InfoIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  api,
  ApiError,
  S,
  apiErrorText,
  SEMANTIC_ID_PATTERN,
  useAuth,
  agentDisplayName,
  projectDisplayName,
  useProject,
  useTheme,
  orgCreatedTarget,
  toastApiError,
  toastFailure,
  failedList,
  followAgentDeletion,
  toldFailure,
  failureNode,
  ModelCatalogSelect,
  modelLabel,
  sameModelRef,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";

import { WorkspaceSelect } from "@prismshadow/penguin-library-workspace/web";
import {
  SemanticIdDetails,
  sayNotCreated,
  useCreateRun,
  useSemanticId,
} from "@prismshadow/penguin-web/features/semantic-id";

import { useCompany } from "./company-state";

import { ErrorLine, InfoFieldLabel, MoneyPerMonthInput, OrgStatusPill } from "./shared";

import { fromStoredUsd, isBudgetText, toStoredUsd } from "./budget-input";

import {
  EMPTY_ORG_DRAFT,
  draftBudget,
  clearOrgDraft,
  hasContent,
  loadOrgDraft,
  orgDraftKey,
  saveOrgDraft,
} from "./org-draft";

import { orgDeletePlan } from "./org-delete-plan";
import type { OrgDeletePlan } from "./org-delete-plan";

const APPROVAL_MODES: readonly OrgApprovalMode[] = ["allow-all", "read-only", "deny-all"];

/**
 * The working languages an organization can be set to. An organization written before the
 * field existed carries none, which the server reads as English — so does this dialog, or
 * saving an unrelated field would silently re-declare the language.
 */
const ORG_LANGUAGES: readonly OrgLanguage[] = ["zh", "en"];
const DEFAULT_ORG_LANGUAGE: OrgLanguage = "en";

/**
 * The CEO's monthly budget the dialog offers, in USD — the field shows it in the reader's own
 * currency. It is the whole company's ceiling: the chart's budgets are cumulative over an
 * employee and its subordinates, and everyone reports to the CEO. The server applies the same
 * default when the field is left empty.
 */
const DEFAULT_CEO_BUDGET_USD = 100;

/** A typed field with its title, its "?", the line under it (a hint, or the error in its place). */
function TextField({
  label,
  value,
  onChange,
  info,
  required = false,
  optional = false,
  description,
  error,
  placeholder,
  disabled = false,
  autoFocus = false,
  mono = false,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  info?: ReactNode;
  /** The control's own `required`, for assistive technology; nothing is drawn for it. */
  required?: boolean;
  /** Says "(optional)" after the label (the kit's Forms pattern). */
  optional?: boolean;
  description?: ReactNode;
  error?: string | undefined;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  mono?: boolean;
  /** A textarea of this many rows instead of a one-line box. */
  rows?: number;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined;
  const common = {
    id,
    value,
    required,
    disabled,
    autoFocus,
    autoComplete: "off",
    "aria-invalid": invalid || undefined,
    ...(invalid || description !== undefined ? { "aria-describedby": under } : {}),
    ...(placeholder !== undefined ? { placeholder } : {}),
    ...(mono ? { className: "font-mono" } : {}),
  };
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel
        htmlFor={id}
        {...(info !== undefined ? { info, infoSubject: label } : {})}
        optional={optional}
      >
        {label}
      </FieldLabel>
      {rows !== undefined ? (
        <Textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input {...common} onChange={(e) => onChange(e.target.value)} />
      )}
      {invalid ? (
        <FieldError id={under}>{error}</FieldError>
      ) : (
        description !== undefined && <FieldDescription id={under}>{description}</FieldDescription>
      )}
    </Field>
  );
}

/** A pick-one list with its title: the kit's Select, as wide as the form. */
function SelectField<T extends string>({
  label,
  info,
  required = false,
  value,
  items,
  onChange,
  disabled = false,
}: {
  label: string;
  info?: ReactNode;
  required?: boolean;
  value: T;
  items: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id} {...(info !== undefined ? { info, infoSubject: label } : {})}>
        {label}
      </FieldLabel>
      <Select
        items={items}
        value={value}
        required={required}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null) onChange(next as T);
        }}
      >
        <SelectTrigger id={id} aria-required={required || undefined} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** An alert dialog's verdict: the kit's AlertDialogAction, run by `onConfirm`. */
function ConfirmAction({
  onConfirm,
  ...props
}: Omit<ComponentProps<typeof AlertDialogAction>, "onClick"> & { onConfirm: () => void }) {
  return <AlertDialogAction {...props} onClick={onConfirm} />;
}

/**
 * A yes-or-no question over the dialog, on the kit's AlertDialog: the verdict's button carries
 * `onConfirm`, Cancel and Esc close it — except while the action runs, which it then sees
 * through. `destructive` reddens the verdict for a deletion.
 */
function ConfirmDialog({
  open,
  title,
  confirmLabel,
  busy = false,
  confirmDisabled = false,
  destructive = false,
  onClose,
  onConfirm,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <ConfirmAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy || confirmDisabled}
            onConfirm={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </ConfirmAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The Project's configured models, loaded once per open; null until they arrive, with the failure kept beside them. */
function useProjectModels(projectId: string, open: boolean) {
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  useEffect(() => {
    if (!open || !projectId) return;
    let cancelled = false;
    setModels(null);
    setError(null);
    api
      .getModels(projectId, null)
      .then((res) => {
        if (!cancelled) setModels(res);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(
          failureNode(e, {
            text: S.company.modelsLoadFailed,
            what: "a Project's models could not be listed",
          }),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectId]);
  return { models, error };
}

/**
 * The model field: the App's own model picker (ModelCatalogSelect in its form shape — the same
 * searchable, grouped, key-configured-first dialog the chat composer and the Project's
 * default-model setting open), with this field's two extra states around it.
 *
 * Empty is a choice here, not a gap: it means "follow the Project's default", and the trigger
 * says so itself, naming that default when the list says which model it is. The panel offers
 * models only, so the way back to empty is the field's own control under the trigger once a
 * model is picked. A stored model that is no longer configured is kept rather than
 * silently replaced — the trigger names the id as stored, with a line underneath saying the
 * Project no longer lists it.
 */
function ModelField({
  models,
  loadError,
  value,
  onChange,
  disabled,
}: {
  models: ModelsResponse | null;
  /** Why the models could not be listed, in the field's words. */
  loadError: ReactNode;
  value: ModelRefDto | null;
  onChange: (ref: ModelRefDto | null) => void;
  disabled: boolean;
}) {
  const list = models?.models ?? [];
  // Only once the list has actually arrived: an empty list is also what "still loading" and
  // "could not be read" look like, and neither is evidence that the stored model is gone.
  const stale = models !== null && value !== null && !list.some((m) => sameModelRef(m, value));
  const defaultInfo =
    models?.defaultModel === undefined
      ? undefined
      : list.find((m) => sameModelRef(m, models.defaultModel));
  const defaultLabel =
    defaultInfo !== undefined
      ? S.company.modelProjectDefaultNamed(modelLabel(defaultInfo))
      : S.company.modelProjectDefault;
  const loading = models === null && loadError === null;
  return (
    <Field>
      <InfoFieldLabel label={S.company.modelField} info={S.company.modelInfo} optional />
      <ModelCatalogSelect
        models={list}
        value={value}
        {...(models?.defaultModel !== undefined ? { defaultModel: models.defaultModel } : {})}
        onChange={onChange}
        disabled={disabled || loading}
        variant="form"
        emptyLabel={loading ? S.common.loading : defaultLabel}
        {...(defaultInfo !== undefined ? { emptyModel: defaultInfo } : {})}
      />
      {loadError !== null ? (
        <FieldError>{loadError}</FieldError>
      ) : value === null ? null : (
        <span className="flex flex-wrap items-baseline gap-x-2">
          {stale && <span className="text-xs text-muted-foreground">{S.company.modelStale}</span>}
          {/* The way back to the Project default, as the action that carries it out. */}
          <Button variant="link" size="xs" disabled={disabled} onClick={() => onChange(null)}>
            {S.company.modelClear}
          </Button>
        </span>
      )}
    </Field>
  );
}

/** The company workspace: the chat draft's directory browser in its form shape; empty means the organization's own directory. */
function WorkspaceField({
  projectId,
  value,
  onChange,
}: {
  projectId: string;
  value: string;
  onChange: (path: string) => void;
}) {
  return (
    <Field>
      <InfoFieldLabel label={S.company.workspaceField} info={S.company.workspaceInfo} optional />
      <WorkspaceSelect
        projectId={projectId}
        workspace={value}
        onChange={onChange}
        variant="form"
        fieldLabel={S.company.workspaceField}
        emptyLabel={S.company.workspaceEmpty}
        clearLabel={S.company.workspaceClear}
      />
    </Field>
  );
}

/**
 * What a host of the create dialog does with a creation, in one place because all four of
 * them — the switcher's menu, the empty sidebar, the empty landing and the "organization is
 * gone" page — owe the shell the same two things.
 *
 * The new organization becomes the shell's current one BEFORE the navigation: creation opens
 * the CEO's desk session, which lives at `/chat/:sessionId` and is therefore not one of the
 * organization's own routes — and those routes are the only other thing that announces which
 * organization the shell is inside. Without this the sidebar would go on listing the previous
 * organization's channels and desks around the conversation the new one just opened.
 *
 * The organization list is refreshed first, and awaited: `setCurrentOrg` only says which key
 * is open, and the switcher's label, the status dot and the page header all read the summary
 * out of that list. A key the list does not hold yet would leave the shell naming nothing for
 * as long as the refresh takes, and the settled-list check that forgets deleted organizations
 * reads the same list.
 */
export function useOrganizationCreated(): (
  detail: OrganizationDetail,
  away: boolean,
) => Promise<void> {
  const navigate = useNavigate();
  const { reloadOrganizations, setCurrentOrg } = useCompany();
  return useCallback(
    async (detail: OrganizationDetail, away: boolean) => {
      await reloadOrganizations();
      if (away) return;
      const target = orgCreatedTarget(detail);
      setCurrentOrg(target.key);
      navigate(target.path);
    },
    [navigate, reloadOrganizations, setCurrentOrg],
  );
}

export function CreateOrganizationDialog({
  open,
  initial,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** A proposal the dialog opens filled in with (the empty landing's cards); the id is still generated. */
  initial?: { name: string; mission: string };
  onClose: () => void;
  /** `away`: the person closed the dialog before the answer came, so nobody goes there. */
  onCreated: (detail: OrganizationDetail, away: boolean) => void;
}) {
  const { projects, currentProject, reloadAgents } = useProject();
  const { user } = useAuth();
  const { organizations } = useCompany();
  const { currency: shownCurrency } = useTheme();
  /** The form counts in the currency it was opened with: a number never changes its money. */
  const [currency, setCurrency] = useState(shownCurrency);
  const [projectId, setProjectId] = useState("");
  const [orgId, setOrgId] = useState("");
  const [name, setName] = useState("");
  const [mission, setMission] = useState("");
  const [modelRef, setModelRef] = useState<ModelRefDto | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [ceoBudget, setCeoBudget] = useState(() => fromStoredUsd(DEFAULT_CEO_BUDGET_USD, currency));
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [idError, setIdError] = useState<string | undefined>(undefined);
  const [missionError, setMissionError] = useState<string | undefined>(undefined);
  const [budgetError, setBudgetError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<ReactNode>(null);
  /** A stored draft was put back into the fields: the notice above them says so and offers to drop it. */
  const [restored, setRestored] = useState(false);
  const run = useCreateRun();
  const { busy } = run;
  /** "Clear draft" awaiting confirmation: it empties every field and the stored draft. */
  const [confirmClear, setConfirmClear] = useState(false);
  const { models, error: modelsError } = useProjectModels(projectId, open);

  // The Project the organization is being created in: the current one on open, changeable
  // below when the user has several.
  useEffect(() => {
    if (!open) return;
    setProjectId(currentProject?.projectId ?? projects[0]?.projectId ?? "");
  }, [open, currentProject, projects]);

  /** The draft's key; null before the target Project is known (nothing to store against). */
  const draftKey = projectId === "" ? null : orgDraftKey(user?.userId ?? null, projectId);

  const resetForm = (draft = EMPTY_ORG_DRAFT) => {
    setOrgId(draft.orgId);
    setName(draft.name);
    setMission(draft.mission);
    setModelRef(draft.model);
    setWorkspace(draft.workspace);
    setCurrency(shownCurrency);
    setCeoBudget(
      draftBudget(draft, shownCurrency) ?? fromStoredUsd(DEFAULT_CEO_BUDGET_USD, shownCurrency),
    );
    setNameError(undefined);
    setIdError(undefined);
    setMissionError(undefined);
    setBudgetError(undefined);
    setFormError(null);
  };

  // Restore on open, and again when the target Project changes: a draft belongs to the
  // Project it was aimed at, since its Workspace and model are that Project's. This also
  // subsumes the old "switching Projects drops the model pick" rule.
  //
  // A proposal outranks the draft's own name and mission — the click asked for THIS one — and
  // the notice above the fields is then not the truth about what is on screen, so it stays
  // down. The two texts are the effect's dependencies rather than the object holding them: a
  // caller building it inline would otherwise reset the form on every render.
  const initialName = initial?.name ?? null;
  const initialMission = initial?.mission ?? null;
  useEffect(() => {
    if (!open) return;
    const draft = draftKey === null ? null : loadOrgDraft(draftKey);
    const base = draft ?? EMPTY_ORG_DRAFT;
    resetForm(
      initialMission === null
        ? base
        : { ...base, name: initialName ?? base.name, mission: initialMission },
    );
    setRestored(draft !== null && initialMission === null);
    // resetForm is a plain setter bundle; re-running on its identity would reset on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draftKey, initialName, initialMission]);

  // Every edit is written straight through: the draft exists for the close nobody meant.
  useEffect(() => {
    if (!open || draftKey === null) return;
    saveOrgDraft(draftKey, {
      orgId,
      name,
      mission,
      workspace,
      model: modelRef,
      ceoBudget,
      currency,
    });
  }, [open, draftKey, orgId, name, mission, workspace, modelRef, ceoBudget, currency]);

  /** The draft the form stands on now; null while the dialog is closed. */
  const shownDraftKey = useRef<string | null>(null);
  useEffect(() => {
    shownDraftKey.current = open ? draftKey : null;
  }, [open, draftKey]);

  /** Whether there is anything in the form a "clear draft" would remove. */
  const draftContent = hasContent({
    orgId,
    name,
    mission,
    workspace,
    model: modelRef,
    ceoBudget,
    currency,
  });

  const dropDraft = () => {
    if (draftKey !== null) clearOrgDraft(draftKey);
    setRestored(false);
    resetForm();
  };

  const ids = useSemanticId({
    typed: orgId,
    name,
    kind: "org",
    taken: organizations.filter((o) => o.projectId === projectId).map((o) => o.orgId),
  });

  const submit = async () => {
    if (run.waiting) return;
    const id = orgId.trim();
    const budget = ceoBudget.trim();
    let bad = false;
    // The id is made from the name; a typed one is checked.
    if (!id && !name.trim()) {
      setNameError(S.company.nameRequired);
      bad = true;
    }
    if (id && !SEMANTIC_ID_PATTERN.test(id)) {
      setIdError(S.company.orgIdHint);
      bad = true;
    }
    if (!mission.trim()) {
      setMissionError(S.company.missionRequired);
      bad = true;
    }
    if (!isBudgetText(budget)) {
      setBudgetError(S.company.ceoBudgetHint);
      bad = true;
    }
    if (bad) {
      // The fields mark themselves invalid on this render; put the caret in the first.
      focusFirstInvalid();
      return;
    }
    if (!projectId) return;
    const current = run.start();
    setFormError(null);
    const kept = () => (draftKey === null ? "" : JSON.stringify(loadOrgDraft(draftKey)));
    const sent = kept();
    try {
      // An omitted budget is the server's own default (100 USD a month); what was typed is in
      // the reader's currency and goes out in USD, which is what the chart file holds.
      const ceoBudgetUsd = toStoredUsd(budget, currency);
      const body: Omit<OrganizationCreateRequest, "orgId"> = {
        mission: mission.trim(),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(workspace.trim() ? { workspace: workspace.trim() } : {}),
        ...(modelRef !== null ? { model: modelRef } : {}),
        ...(ceoBudgetUsd !== null ? { ceoBudget: ceoBudgetUsd } : {}),
      };
      const detail = await ids.create(
        (made) => api.createOrganization(projectId, { orgId: made, ...body }),
        current,
      );
      // The creation made the CEO's Agent, an employee from the start: the Agent list carries
      // every employment mark the shell shows, so it is read again.
      void reloadAgents().catch(() => undefined);
      // The draft did its job: what it held is now an organization. Opened again meanwhile, the
      // form holds it too, unless something else was typed since: that is another one, and stays.
      if (!current.left || kept() === sent) {
        if (draftKey !== null) clearOrgDraft(draftKey);
        if (!current.left || shownDraftKey.current === draftKey) {
          setRestored(false);
          if (current.left) resetForm();
        }
      }
      toast.success(
        current.left
          ? S.semanticId.createdAnyway(name.trim() || detail.orgId)
          : S.company.createdOpeningCeo,
      );
      onCreated(detail, current.left);
    } catch (e) {
      if (current.left) {
        sayNotCreated(name.trim() || ids.value, e, "an organization could not be created");
        return;
      }
      if (ids.refusesTyped(e)) setIdError(apiErrorText(e));
      else setFormError(failureNode(e, { what: "an organization could not be created" }));
    } finally {
      run.end(current);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) run.leave(onClose, onClose);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.company.createTitle}</DialogTitle>
        </DialogHeader>
        {/* Seven fields, one of them a textarea: the body scrolls between a fixed header and footer. */}
        <DialogBody>
          <FieldGroup className="gap-4">
            {restored && (
              <Alert>
                <InfoIcon />
                <AlertDescription>{S.company.draftRestored}</AlertDescription>
              </Alert>
            )}
            {projects.length > 1 && (
              <SelectField
                label={S.project.switcher}
                required
                value={projectId}
                disabled={busy}
                items={projects.map((p) => ({ value: p.projectId, label: projectDisplayName(p) }))}
                onChange={setProjectId}
              />
            )}
            {/* The name is all the id takes: it is made from it, and stands folded away at the end. */}
            <TextField
              label={S.company.displayName}
              value={name}
              error={nameError}
              autoFocus
              disabled={busy}
              onChange={(text) => {
                setName(text);
                setNameError(undefined);
              }}
            />
            <TextField
              label={S.company.mission}
              required
              rows={3}
              value={mission}
              error={missionError}
              info={S.company.missionHint}
              placeholder={S.company.missionPlaceholder}
              disabled={busy}
              onChange={(text) => {
                setMission(text);
                setMissionError(undefined);
              }}
            />
            <ModelField
              models={models}
              loadError={modelsError}
              value={modelRef}
              onChange={setModelRef}
              disabled={busy}
            />
            <WorkspaceField projectId={projectId} value={workspace} onChange={setWorkspace} />
            <MoneyPerMonthInput
              label={S.company.ceoBudget}
              currency={currency}
              value={ceoBudget}
              info={S.company.ceoBudgetHint}
              optional
              {...(budgetError !== undefined ? { error: budgetError } : {})}
              disabled={busy}
              onChange={(text) => {
                setCeoBudget(text);
                setBudgetError(undefined);
              }}
            />
            <SemanticIdDetails
              projectId={projectId}
              kind="org"
              label={S.company.orgId}
              hint={S.company.orgIdHint}
              info={S.company.orgIdInfo}
              value={orgId}
              made={ids.value}
              restored={restored && orgId !== ""}
              source={name.trim() || mission}
              error={idError}
              disabled={busy}
              onChange={(id) => {
                setOrgId(id);
                setIdError(undefined);
              }}
            />
            {formError !== null && <ErrorLine message={formError} onRetry={() => void submit()} />}
          </FieldGroup>
        </DialogBody>
        <DialogFooter>
          {/* Dropping the draft is a form action, not a dialog verdict: it sits away from
              Cancel / Create so a click on it can never be mistaken for either. */}
          {draftContent && (
            <Button
              variant="ghost"
              onClick={() => setConfirmClear(true)}
              disabled={busy}
              className="sm:mr-auto"
            >
              {S.company.clearDraft}
            </Button>
          )}
          <Button variant="outline" onClick={() => run.leave(onClose, onClose)}>
            {S.common.cancel}
          </Button>
          <Button disabled={run.waiting} onClick={() => void submit()}>
            {run.waiting && <Spinner />}
            {run.waiting ? S.company.creating : S.common.create}
          </Button>
        </DialogFooter>
        <ConfirmDialog
          open={confirmClear}
          title={S.company.clearDraft}
          confirmLabel={S.company.clearDraftConfirmLabel}
          destructive
          onClose={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false);
            dropDraft();
          }}
        >
          {S.company.clearDraftConfirm}
        </ConfirmDialog>
      </DialogContent>
    </Dialog>
  );
}

interface OrganizationSettingsProps {
  open: boolean;
  projectId: string;
  orgId: string;
  onClose: () => void;
  /** Settings were written (name, mission, status …): the caller refreshes the list. */
  onChanged: () => void;
  /** The organization was deleted: the caller refreshes the list and leaves its pages. */
  onDeleted?: () => void;
}

/** The settings form's fields, as typed. */
interface OrgSettingsDraft {
  name: string;
  mission: string;
  timezone: string;
  language: OrgLanguage;
  approvalMode: OrgApprovalMode;
  modelRef: ModelRefDto | null;
  workspace: string;
}

/** What the stored settings open the form as (empty fields until they are read). */
function orgSettingsDraft(settings: OrganizationSettings | null): OrgSettingsDraft {
  return {
    name: settings?.name ?? "",
    mission: settings?.mission ?? "",
    timezone: settings?.timezone ?? "",
    language: settings?.language ?? DEFAULT_ORG_LANGUAGE,
    approvalMode: settings?.approvalMode ?? "allow-all",
    modelRef: settings?.model ?? null,
    workspace: settings?.workspace ?? "",
  };
}

/** A draft as a save compares it: text trimmed, the model as its paired reference alone. */
const normalizedOrgDraft = (d: OrgSettingsDraft) => ({
  ...d,
  name: d.name.trim(),
  mission: d.mission.trim(),
  timezone: d.timezone.trim(),
  workspace: d.workspace.trim(),
  modelRef:
    d.modelRef === null ? null : { provider: d.modelRef.provider, modelId: d.modelRef.modelId },
});

/**
 * What the delete reaches, as the delete-impact block lists it: one row per Agent, those that go
 * for good first, then the ones kept with the reason. A long list scrolls inside the dialog.
 */
function DeleteImpact({ plan }: { plan: OrgDeletePlan }) {
  if (plan.toDelete.length === 0 && plan.kept.length === 0) return null;
  return (
    <ItemGroup
      aria-label={S.company.deleteOrgImpact}
      className="max-h-48 overflow-y-auto rounded-lg border bg-muted/50 p-1"
    >
      {plan.toDelete.map((agent) => (
        <Item key={agent.agentId} size="xs" className="px-2" data-impact="deleted">
          <ItemMedia variant="icon">
            <Trash2Icon />
          </ItemMedia>
          <ItemContent className="min-w-0 flex-row items-baseline gap-2">
            <ItemTitle>{agentDisplayName(agent)}</ItemTitle>
            <span className="truncate text-sm text-muted-foreground">
              {S.company.deleteOrgGone}
            </span>
          </ItemContent>
        </Item>
      ))}
      {plan.kept.map(({ agent, reason }) => (
        <Item key={agent.agentId} size="xs" className="px-2" data-impact="kept">
          <ItemMedia variant="icon">
            <BotIcon />
          </ItemMedia>
          <ItemContent className="min-w-0 flex-row items-baseline gap-2">
            <ItemTitle>{agentDisplayName(agent)}</ItemTitle>
            <span className="truncate text-sm text-muted-foreground">
              {reason.kind === "builtin"
                ? S.company.deleteOrgKeptReason.builtin
                : reason.kind === "employment_unknown"
                  ? S.company.deleteOrgKeptReason.unknown
                  : S.company.deleteOrgKeptReason.elsewhere(
                      reason.orgNames.join(S.todo.listSeparator),
                    )}
            </span>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  );
}

export function OrganizationSettingsDialog({ open, ...props }: OrganizationSettingsProps) {
  // Mounted only while open (and through its exit, DialogPresence), so every opening reads the
  // stored settings afresh.
  return (
    <DialogPresence when={open}>
      {(_, presence) => <OrganizationSettingsForm {...props} {...presence} />}
    </DialogPresence>
  );
}

function OrganizationSettingsForm({
  projectId,
  orgId,
  onClose,
  onChanged,
  onDeleted,
  open,
  onOpenChangeComplete,
}: Omit<OrganizationSettingsProps, "open"> & Required<DialogPresenceProps>) {
  /** Stored settings as loaded on open (null until then) — the form's baseline. */
  const [settings, setSettings] = useState<OrganizationSettings | null>(null);
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const form = useFormDraft(orgSettingsDraft(settings), { normalize: normalizedOrgDraft });
  const { name, mission, timezone, language, approvalMode, modelRef, workspace } = form.draft;
  const [busy, setBusy] = useState(false);
  const { reloadAgents } = useProject();
  /** The delete confirmation, and what has been typed into it (the id, to mean it). */
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typedId, setTypedId] = useState("");
  /** Whether the organization's Agents go with it: the confirmation's checkbox, on by default. */
  const [deleteAgents, setDeleteAgents] = useState(true);
  /** The Project's Agent list as read when the confirmation opened; null while it is read. */
  const [deleteRead, setDeleteRead] = useState<AgentsResponse | null>(null);
  /** Why that list could not be read, in the confirmation's words; null while it is read or once it was. */
  const [deleteListFailure, setDeleteListFailure] = useState<ReactNode>(null);
  /** Reads of that list so far: only the newest one's answer is applied. */
  const deleteListAsked = useRef(0);
  const { models, error: modelsError } = useProjectModels(projectId, true);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  /**
   * The organization always has a name, a mission and a timezone: an emptied one is said under
   * its field when Save is pressed (the kit's Forms pattern), then as it changes.
   */
  const problems = {
    name: name.trim() === "" ? S.company.nameRequired : undefined,
    mission: mission.trim() === "" ? S.company.missionRequired : undefined,
    timezone: timezone.trim() === "" ? S.company.timezoneRequired : undefined,
  };
  const valid = Object.values(problems).every((p) => p === undefined);
  const [submitted, setSubmitted] = useState(false);
  const shown: Partial<typeof problems> = submitted ? problems : {};
  const deleteList = deleteRead?.agents ?? null;
  const deletePlan: OrgDeletePlan | null =
    deleteRead === null
      ? null
      : orgDeletePlan(deleteRead.agents, orgId, deleteRead.unreadableCharts ?? []);
  /** The Agents go too: the box is on and the list it names has arrived. */
  const agentsGo = deleteAgents && deletePlan !== null;

  /** Reads the Agent list afresh, never the shell's copy, which may predate the last hire. */
  const readDeleteList = () => {
    setDeleteRead(null);
    setDeleteListFailure(null);
    const ask = ++deleteListAsked.current;
    api
      .listAgents(projectId, null)
      .then((res) => {
        if (ask === deleteListAsked.current) setDeleteRead(res);
      })
      .catch((e: unknown) => {
        if (ask !== deleteListAsked.current) return;
        setDeleteListFailure(
          failureNode(e, {
            text: S.company.deleteOrgAgentsLoadFailed,
            what: "a Project's Agents could not be listed",
          }),
        );
      });
  };

  /** Whether the organization is no longer there: its own read answers 404. */
  const organizationGone = async () => {
    try {
      await api.getOrganization(projectId, orgId);
      return false;
    } catch (err) {
      return err instanceof ApiError && err.status === 404;
    }
  };

  const openDeleteConfirm = () => {
    setTypedId("");
    setDeleteAgents(true);
    setConfirmDelete(true);
    readDeleteList();
  };

  const doDelete = async () => {
    setBusy(true);
    try {
      // The request names what the confirmation showed as going; the server deletes no other.
      const report = await api.deleteOrganization(
        projectId,
        orgId,
        agentsGo && deletePlan !== null
          ? { agentIds: deletePlan.toDelete.map((a) => a.agentId) }
          : {},
      );
      setConfirmDelete(false);
      const nameOf = (agentId: string) => {
        const agent = deleteList?.find((a) => a.agentId === agentId);
        return agent === undefined ? agentId : agentDisplayName(agent);
      };
      // Each Agent is off every list already; its files go in the background, on a card that
      // shows once that takes a while.
      for (const { agentId, deletion } of report.deletedAgents) {
        void followAgentDeletion({ projectId, machineId: null, name: nameOf(agentId), deletion });
      }
      // Kept against what the confirmation said: because a chart became unreadable, or hired
      // or employed elsewhere since — each said for what it is.
      const separator = S.todo.listSeparator;
      const shownKept = new Set(deletePlan?.kept.map(({ agent }) => agent.agentId) ?? []);
      const surprises = report.keptAgents.filter((k) => !shownKept.has(k.agentId));
      const unknown = surprises.filter((k) => k.reason === "employment_unknown");
      const changed = surprises.filter((k) => k.reason !== "employment_unknown");
      const unreadableOrgs = (report.unreadableCharts ?? []).map((c) => c.orgName);
      const kept =
        (unknown.length === 0
          ? ""
          : S.company.deleteOrgKeptUnreadableAfterAll(
              failedList(
                unknown.map((k) => nameOf(k.agentId)),
                separator,
              ),
              unreadableOrgs.join(separator),
            )) +
        (changed.length === 0
          ? ""
          : S.company.deleteOrgKeptAfterAll(
              failedList(
                changed.map((k) => nameOf(k.agentId)),
                separator,
              ),
            ));
      const [firstFailure] = report.failedAgents;
      if (firstFailure !== undefined) {
        const names = failedList(
          report.failedAgents.map((f) => nameOf(f.agentId)),
          S.todo.listSeparator,
        );
        // The report carries each refusal's code: worded as the same error answered alone would be.
        const reason = apiErrorText(new ApiError(409, firstFailure.code, firstFailure.message));
        toastFailure(
          toldFailure(`${S.company.deleteOrgAgentsFailed(orgId, names)} — ${reason}${kept}`, {
            what: "an organization's Agents could not all be deleted",
            code: firstFailure.code,
            detail: firstFailure.message,
          }),
        );
      } else if (report.deletedAgents.length > 0) {
        toast.success(`${S.company.deletedWithAgents(orgId, report.deletedAgents.length)}${kept}`);
      } else {
        toast.success(`${S.company.deleted(orgId)}${kept}`);
      }
      onClose();
      onDeleted?.();
    } catch (e) {
      // The answer may have been lost after the organization went (a dropped connection, a
      // timeout): whether it is still there decides between the refusal and leaving its pages.
      if (await organizationGone()) {
        setConfirmDelete(false);
        toast.success(S.company.deletedAnswerLost(orgId));
        onClose();
        onDeleted?.();
      } else {
        toastApiError(e);
        onChanged();
      }
    } finally {
      setBusy(false);
      // Whatever the answer, even none in time, employments may have changed: the Agent list
      // carries every employment mark the shell shows, so it is read again.
      void reloadAgents().catch(() => undefined);
    }
  };

  const load = useCallback(() => {
    let cancelled = false;
    setSettings(null);
    setLoadError(null);
    void api
      .getOrganization(projectId, orgId)
      .then((detail) => {
        if (!cancelled) setSettings(detail.settings);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setLoadError(failureNode(e, { what: "an organization's settings could not be loaded" }));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, orgId]);

  useEffect(() => load(), [load]);

  /**
   * One PATCH; the answer becomes the stored settings. The pause / resume writes through here
   * alone, and the typed fields beside it keep their edits against the new baseline.
   */
  const patch = async (body: OrganizationPatchRequest) => {
    setBusy(true);
    try {
      setSettings(await api.patchOrganization(projectId, orgId, body));
      toast.success(S.common.saved);
      onChanged();
      return true;
    } catch (e) {
      toastApiError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (settings === null || !form.dirty) return;
    setSubmitted(true);
    if (!valid) {
      focusFirstInvalid();
      return;
    }
    const body: OrganizationPatchRequest = {};
    if (name.trim() !== settings.name) body.name = name.trim();
    if (mission.trim() !== settings.mission) body.mission = mission.trim();
    if (timezone.trim() !== settings.timezone) body.timezone = timezone.trim();
    if (language !== (settings.language ?? DEFAULT_ORG_LANGUAGE)) body.language = language;
    if (approvalMode !== settings.approvalMode) body.approvalMode = approvalMode;
    // Clearing sends null: the organization returns to the Project default / its own directory.
    const storedModel = settings.model ?? null;
    if (!(storedModel === null && modelRef === null) && !sameModelRef(storedModel, modelRef)) {
      body.model = modelRef;
    }
    const nextWorkspace = workspace.trim();
    if (nextWorkspace !== (settings.workspace ?? "")) {
      body.workspace = nextWorkspace === "" ? null : nextWorkspace;
    }
    void patch(body).then((ok) => {
      if (ok) onClose();
    });
  };

  const hydrated = settings !== null;
  const paused = settings?.status === "paused";
  const typeIdHint = S.company.deleteOrgTypeId(orgId);
  const typeIdField = `${orgId}-delete-type-id`;
  const agentsBox = `${orgId}-delete-agents`;
  const sections = S.company.settingsSections;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{S.company.settingsTitle}</DialogTitle>
        </DialogHeader>
        {loadError !== null && (
          <ErrorLine message={S.company.settingsLoadFailed} detail={loadError} onRetry={load} />
        )}
        {/* Three sections of fields: they scroll between a fixed header and footer, so Save and
            the close button stay on screen. */}
        <DialogBody>
          <FieldGroup>
            <FieldSet>
              <FieldLegend>{sections.profile}</FieldLegend>
              <FieldGroup>
                <TextField
                  label={S.company.displayName}
                  required
                  value={name}
                  error={shown.name}
                  disabled={!hydrated || busy}
                  onChange={(text) => form.patch({ name: text })}
                />
                <TextField
                  label={S.company.mission}
                  required
                  rows={3}
                  value={mission}
                  error={shown.mission}
                  disabled={!hydrated || busy}
                  description={S.company.missionHint}
                  onChange={(text) => form.patch({ mission: text })}
                />
              </FieldGroup>
            </FieldSet>
            <FieldSeparator />
            <FieldSet>
              <FieldLegend>{sections.runs}</FieldLegend>
              <FieldGroup>
                <ModelField
                  models={models}
                  loadError={modelsError}
                  value={modelRef}
                  onChange={(next) => form.patch({ modelRef: next })}
                  disabled={!hydrated || busy}
                />
                <WorkspaceField
                  projectId={projectId}
                  value={workspace}
                  onChange={(next) => form.patch({ workspace: next })}
                />
                <SelectField
                  label={S.company.approvalMode}
                  info={S.company.approvalModeInfo}
                  value={approvalMode}
                  disabled={!hydrated || busy}
                  items={APPROVAL_MODES.map((m) => ({
                    value: m,
                    label: S.company.approvalModes[m] ?? m,
                  }))}
                  onChange={(next) => form.patch({ approvalMode: next })}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    label={S.company.timezone}
                    required
                    mono
                    value={timezone}
                    error={shown.timezone}
                    disabled={!hydrated || busy}
                    description={S.company.timezoneHint}
                    info={S.company.timezoneInfo}
                    onChange={(text) => form.patch({ timezone: text })}
                  />
                  <SelectField
                    label={S.company.language}
                    info={S.company.languageInfo}
                    value={language}
                    disabled={!hydrated || busy}
                    items={ORG_LANGUAGES.map((l) => ({ value: l, label: S.company.languages[l] }))}
                    onChange={(next) => form.patch({ language: next })}
                  />
                </div>
              </FieldGroup>
            </FieldSet>
            <FieldSeparator />
            {/* Pausing and deleting are decisions, not drafts: each acts at once (deleting after
              its confirmation), apart from everything Save writes. */}
            <FieldSet>
              <FieldLegend>{sections.lifecycle}</FieldLegend>
              <FieldGroup>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle className="flex flex-wrap items-center gap-2">
                      {S.company.status}
                      {settings !== null && <OrgStatusPill org={settings} />}
                    </FieldTitle>
                    <FieldDescription>{S.company.pauseInfo}</FieldDescription>
                  </FieldContent>
                  <Button
                    variant="outline"
                    disabled={!hydrated || busy}
                    onClick={() => void patch({ status: paused ? "active" : "paused" })}
                  >
                    {paused ? S.company.resume : S.company.pause}
                  </Button>
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle>{S.company.deleteOrg}</FieldTitle>
                    <FieldDescription>{S.company.deleteOrgDesc}</FieldDescription>
                  </FieldContent>
                  <Button
                    variant="destructive"
                    disabled={!hydrated || busy}
                    onClick={openDeleteConfirm}
                  >
                    {S.common.delete}
                  </Button>
                </Field>
              </FieldGroup>
            </FieldSet>
          </FieldGroup>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={requestClose} disabled={busy}>
            {S.common.cancel}
          </Button>
          {/* Waits for a change, never for the form to be right: pressing it checks it. */}
          <Button disabled={!hydrated || busy || !form.dirty} onClick={save}>
            {S.common.save}
          </Button>
        </DialogFooter>
        {/* The delete-impact block: what goes, what stays, and the id typed to mean it. */}
        <AlertDialog
          open={confirmDelete}
          onOpenChange={(next) => {
            // The delete is permanent for the Agents: once it runs, it is seen through.
            if (!next && !busy) setConfirmDelete(false);
          }}
        >
          <AlertDialogContent className="sm:max-w-lg">
            <AlertDialogHeader>
              <AlertDialogTitle>
                {S.company.deleteOrgTitle(settings?.name ?? orgId)}
              </AlertDialogTitle>
              <AlertDialogDescription>{S.company.deleteOrgConfirm}</AlertDialogDescription>
            </AlertDialogHeader>
            <FieldGroup className="gap-4">
              <Field
                orientation="horizontal"
                data-disabled={busy || deletePlan === null || undefined}
              >
                <Checkbox
                  id={agentsBox}
                  checked={agentsGo}
                  disabled={busy || deletePlan === null}
                  onCheckedChange={(checked) => setDeleteAgents(checked)}
                />
                <FieldLabel htmlFor={agentsBox} className="font-normal">
                  {S.company.deleteOrgAgents(
                    deletePlan === null ? null : deletePlan.toDelete.length,
                  )}
                </FieldLabel>
              </Field>
              {agentsGo && deletePlan !== null && <DeleteImpact plan={deletePlan} />}
              {agentsGo && deletePlan !== null && deletePlan.unreadable.length > 0 && (
                <Alert>
                  <TriangleAlertIcon />
                  <AlertDescription>
                    {S.company.deleteOrgChartUnreadable(
                      deletePlan.unreadable.map((c) => c.orgName).join(S.todo.listSeparator),
                    )}
                  </AlertDescription>
                </Alert>
              )}
              {deleteListFailure !== null ? (
                <ErrorLine message={deleteListFailure} onRetry={readDeleteList} />
              ) : (
                deletePlan === null && (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner />
                    {S.common.loading}
                  </p>
                )
              )}
              <Field>
                <FieldLabel htmlFor={typeIdField}>{typeIdHint}</FieldLabel>
                <Input
                  id={typeIdField}
                  autoFocus
                  className="font-mono"
                  placeholder={orgId}
                  value={typedId}
                  disabled={busy}
                  autoComplete="off"
                  onChange={(e) => setTypedId(e.target.value)}
                />
              </Field>
            </FieldGroup>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
              <ConfirmAction
                variant="destructive"
                // Nothing is armed until the Agents it names have arrived; after a failed read
                // the box is off, and the organization alone can go.
                disabled={
                  busy ||
                  typedId.trim() !== orgId ||
                  (deleteList === null && deleteListFailure === null)
                }
                onConfirm={() => void doDelete()}
              >
                {busy && <Spinner />}
                {S.company.deleteOrg}
              </ConfirmAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
