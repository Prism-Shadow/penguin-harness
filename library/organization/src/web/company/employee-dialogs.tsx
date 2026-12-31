/**
 * The org chart's personnel dialogs. Hire: a new employee takes only a name, and everything that can
 * stay as it is stands folded under Details; an existing Agent of the Project is picked instead. Edit:
 * one form for everything the organization says about a person, whose Save writes only what changed.
 * The desk renewal writes the workspace and opens a fresh desk session in one confirm.
 *
 * The buttons are pressable and check the form when pressed; closing with unsaved edits asks first. A
 * hire asks first only when a new Agent's plugin brings a stdio MCP server, showing the command it
 * runs on this server.
 *
 * The thinking level is not the chart's: a desk reads it from the employee's Agent config at every new
 * model context, so that config is what the edit writes. A level picked inside the desk session pins
 * only that session, which the dialog says when the current desk is pinned.
 */
import { useEffect, useId, useState, type ReactNode } from "react";

import type { AgentModelConfigDto } from "@prismshadow/penguin-library-agent/types";
import type {
  OrgEmployeeItem,
  OrgHireRequest,
} from "@prismshadow/penguin-library-organization/types";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  Button,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Spinner,
  discardUnsaved,
  toast,
  useFormDraft,
  useGuardedClose,
  useUnsavedChanges,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, TerminalIcon } from "lucide-react";
import {
  api,
  ApiError,
  S,
  isConversationAgent,
  SEMANTIC_ID_PATTERN,
  agentDisplayName,
  useProject,
  useTheme,
  AvatarPicker,
  toastApiError,
  toastFailure,
  failureNode,
  failureOf,
  appliedLevel,
  effectiveThinkingLevel,
  modelDefaultLevel,
  offersThinkingChoice,
  pickerLevels,
  sameModelRef,
  thinkingLevelLabel,
  thinkingLevelName,
  focusFirstInvalid,
  inOpenDialog,
} from "@prismshadow/penguin-web/internal";
import type { Currency, ThinkingRow } from "@prismshadow/penguin-web/internal";
import {
  DetailsFold,
  MadeIdField,
  RestoredDraft,
  sayNotCreated,
  useCreateDraft,
  useCreateRun,
  useSemanticId,
} from "@prismshadow/penguin-web/features/semantic-id";

import {
  SkillPickList,
  addSkillNames,
  removeSkillNames,
  toggleSkillName,
  type PickableItem,
} from "@prismshadow/penguin-library-agent/web/skills";
import { StdioDisclosure, stdioServers } from "@prismshadow/penguin-library-plugin/web";

import type { DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useCompany } from "./company-state";
import { SelectField, TextField } from "./form-fields";
import { MoneyPerMonthInput } from "./shared";
import { formatOrgMoney, fromStoredUsd, isBudgetText, toStoredUsd } from "./budget-input";
import { deskRenewPlan } from "./desk-renew";
import { EmployeeAvatar } from "./employee-avatar";
import { managerCandidates } from "./org-chart-tree";

/** The plugins a new employee starts with: the organization procedures and the development skills. */
const DEFAULT_EMPLOYEE_PLUGINS = ["agent-company", "agent-development"];

/**
 * The open dialog's first field: a text box or a pick-one list, never a label's "?", nor the
 * hidden input that a choice of two above it keeps for forms.
 */
function firstFormControl(): HTMLElement | null {
  return inOpenDialog(
    '[data-slot="dialog-body"] :is(input:not([aria-hidden="true"]), textarea, [data-slot="select-trigger"]):not([disabled])',
  );
}

/** An Agent of the Project to hire as it is: the kit's Combobox, typed into to find one. */
interface AgentChoice {
  value: string;
  label: string;
}

function AgentField({
  choices,
  loading,
  value,
  error,
  onChange,
}: {
  choices: readonly AgentChoice[];
  /** The Project's Agents are still being read: that is said, not that nobody is left. */
  loading: boolean;
  value: string;
  /** Hire pressed with no Agent chosen: said under the box. */
  error?: string | undefined;
  onChange: (agentId: string) => void;
}) {
  const id = useId();
  const under = `${id}-under`;
  const none = choices.length === 0;
  return (
    <Field data-invalid={error !== undefined || undefined}>
      <FieldLabel htmlFor={id} info={S.company.chart.agentHint} infoSubject={S.company.chart.agent}>
        {S.company.chart.agent}
      </FieldLabel>
      <Combobox
        items={choices}
        value={choices.find((c) => c.value === value) ?? null}
        onValueChange={(next: AgentChoice | null) => {
          if (next !== null) onChange(next.value);
        }}
        disabled={none}
      >
        <ComboboxInput
          id={id}
          className="w-full"
          disabled={none}
          required
          aria-invalid={error !== undefined || undefined}
          aria-describedby={error !== undefined ? under : undefined}
          placeholder={
            !none
              ? S.company.chart.agentSearch
              : loading
                ? S.common.loading
                : S.company.chart.noAgentsLeft
          }
        />
        <ComboboxContent>
          <ComboboxEmpty>{S.company.chart.agentNoMatch}</ComboboxEmpty>
          <ComboboxList>
            {(item: AgentChoice) => (
              <ComboboxItem key={item.value} value={item}>
                {item.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldError id={under}>{error}</FieldError>
    </Field>
  );
}

/**
 * The form dialog every personnel edit is: the kit's Dialog, whose Esc, scrim and corner close
 * all go through the guarded close (which asks first when something typed would be lost), with
 * Cancel and the one action in its footer.
 */
function FormDialog({
  open = true,
  onOpenChangeComplete,
  title,
  description,
  onRequestClose,
  action,
  actionDisabled,
  onAction,
  busy,
  closable = false,
  wide = false,
  failed,
  children,
}: {
  open?: boolean;
  /** The root's: a caller that keeps the dialog mounted through its exit hears it end here. */
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  title: string;
  /** The line under the title: what the value is now, in an edit. */
  description?: ReactNode;
  onRequestClose: () => void;
  action: string;
  actionDisabled: boolean;
  onAction: () => void;
  busy: boolean;
  /** Cancel stays live while the action runs: the caller says its end elsewhere. */
  closable?: boolean;
  wide?: boolean;
  /** Why the last press did not go through, for no one field: over the buttons, always in sight. */
  failed?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onRequestClose();
      }}
      {...(onOpenChangeComplete ? { onOpenChangeComplete } : {})}
    >
      <DialogContent
        className={wide ? "sm:max-w-lg" : "sm:max-w-md"}
        // The field the dialog is for takes the focus, not the "?" beside its label (which comes
        // first in the tab order).
        // While that field is still loading (and disabled) the dialog itself holds the focus.
        initialFocus={() =>
          firstFormControl() ?? inOpenDialog('[data-slot="dialog-content"]') ?? true
        }
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description !== undefined && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {/* The one scroller: the title and the actions stay whole however long the form is. */}
        <DialogBody>{children}</DialogBody>
        <FieldError>{failed}</FieldError>
        <DialogFooter>
          <Button variant="outline" onClick={onRequestClose} disabled={busy && !closable}>
            {S.common.cancel}
          </Button>
          <Button disabled={actionDisabled} onClick={onAction}>
            {busy && <Spinner />}
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A library plugin as a picker row, keeping what the hire confirmation reads: its title and its MCP servers. */
type HirePluginItem = PickableItem & Pick<PluginItem, "title" | "titleZh" | "mcpServers">;

/** The hire form's fields, as typed. */
interface HireDraft {
  source: "new" | "existing";
  /** The existing Agent picked. */
  agentId: string;
  /** The new employee's name: its Agent's, and so what the organization calls it. */
  name: string;
  /** What the organization calls an existing Agent; empty, by the Agent's own name. */
  nameHere: string;
  /** The id typed under Details; empty, it is made from the name. */
  newId: string;
  title: string;
  reportsTo: string;
  duties: string;
  /** The new Agent's description; empty, the duties are. */
  description: string;
  plugins: string[];
  /** The new Agent's thinking level; empty for the Project's default. */
  level: string;
  budget: string;
  /** The currency the form was opened in: a number typed never changes its money. */
  currency: Currency;
  workspace: string;
  /**
   * A new employee whose hire got no answer, or a server's failure: they may stand on the chart all
   * the same, and the next press looks there first instead of hiring them a second time.
   */
  unsure: { agentId: string; name: string } | null;
}

interface HireDialogProps extends DialogPresenceProps {
  projectId: string;
  orgId: string;
  /** The employee the new hire reports to unless Details says otherwise. */
  manager: OrgEmployeeItem;
  /** Opened for the whole company rather than from one person, who is then in the title. */
  chooseManager?: boolean;
  employees: readonly OrgEmployeeItem[];
  onClose: () => void;
  /**
   * Somebody was hired, or may have been (no answer came): the chart is to be read again. Called
   * also when the dialog was closed before the answer.
   */
  onHired: () => void;
}

/** The page mounts it per opening and through its exit (DialogPresence), like the two below. */
export function HireDialog({
  projectId,
  orgId,
  manager,
  chooseManager = false,
  employees,
  onClose,
  onHired,
  open,
  onOpenChangeComplete,
}: HireDialogProps) {
  /** The plugin library, for the picker; null while it is read. */
  const [library, setLibrary] = useState<HirePluginItem[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void api
      .getPluginLibrary(null)
      .then((res) => res.groups.flatMap((g) => g.plugins))
      .catch(() => [])
      .then((plugins) => {
        if (!cancelled) setLibrary(plugins);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const { agents, agentsLoading, reloadAgents } = useProject();
  const { currency: shownCurrency } = useTheme();
  const company = useCompany();

  /** Agents of the Project not yet in the organization; never the system Agent, which takes no work. */
  const employed = new Set(employees.map((e) => e.agentId));
  const candidates = agents.filter((a) => isConversationAgent(a) && !employed.has(a.agentId));

  const [opening] = useState<HireDraft>(() => ({
    source: "new",
    agentId: "",
    name: "",
    nameHere: "",
    newId: "",
    title: "",
    reportsTo: manager.agentId,
    duties: "",
    description: "",
    plugins: DEFAULT_EMPLOYEE_PLUGINS,
    level: "",
    budget: "",
    currency: shownCurrency,
    workspace: "",
    unsure: null,
  }));
  const form = useCreateDraft(`hire/${projectId}/${orgId}`, opening, {
    // Opened from a person, it hires for them.
    restore: (d) => (chooseManager ? d : { ...d, reportsTo: manager.agentId }),
    normalize: (d) => ({
      ...d,
      name: d.name.trim(),
      nameHere: d.nameHere.trim(),
      newId: d.newId.trim(),
      title: d.title.trim(),
      duties: d.duties.trim(),
      description: d.description.trim(),
      plugins: [...d.plugins].sort(),
      budget: d.budget.trim(),
      workspace: d.workspace.trim(),
    }),
  });
  const { source, agentId, name, nameHere, newId, title, duties, plugins, level } = form.draft;
  const { description, budget, currency, workspace, unsure } = form.draft;
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const levels = useNewcomerLevels(projectId, orgId);
  /** What the server refused about the typed id, under it until the next edit. */
  const [refused, setRefused] = useState<ReactNode>(undefined);
  /** Any other failure of the hire. */
  const [failed, setFailed] = useState<ReactNode>(undefined);
  const run = useCreateRun(form);
  const { busy } = run;
  /** Hiring waits on the confirmation a new Agent's stdio MCP server asks for: the command it runs on this server. */
  const [stdioConfirmOpen, setStdioConfirmOpen] = useState(false);
  const askClose = useGuardedClose(onClose, form.scope);

  const ids = useSemanticId({
    typed: newId,
    name,
    kind: "agent",
    // Somebody whose Agent was deleted keeps their id on the chart.
    taken: [...agents.map((a) => a.agentId), ...employed],
  });
  // Left empty, the server partitions the shared workspace by Agent id, so the placeholder
  // shows the directory this hire will actually get; nothing while nobody is picked.
  const hireAgentId = source === "existing" ? agentId : ids.value;
  const picked = agents.find((a) => a.agentId === agentId);
  const hireName =
    source === "new"
      ? name.trim() || ids.value
      : nameHere.trim() || (picked !== undefined ? agentDisplayName(picked) : agentId);

  // Checked on Hire (the kit's Forms pattern); after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const idBroken = newId.trim() !== "" && !SEMANTIC_ID_PATTERN.test(newId.trim());
  const problems = {
    agentId: source === "existing" && agentId === "" ? S.company.chart.agentRequired : undefined,
    name: source === "new" && ids.value === "" ? S.company.chart.hireNameRequired : undefined,
    newId: source === "new" && idBroken ? S.company.chart.agentIdHint : undefined,
    budget: isBudgetText(budget) ? undefined : S.company.chart.budgetHint,
  };
  const valid = Object.values(problems).every((p) => p === undefined);
  const shown: Partial<typeof problems> = submitted ? problems : {};
  const idError = refused ?? shown.newId;

  /** The new Agent's picked plugins that carry a stdio MCP server: hiring runs their commands on this server. */
  const stdioSeeds =
    source === "new"
      ? (library ?? []).filter(
          (plugin) => plugins.includes(plugin.name) && stdioServers(plugin).length > 0,
        )
      : [];

  /** `confirmed`: the stdio confirmation was answered, or nothing picked asks for one. */
  const hire = async (confirmed = false) => {
    if (busy) return;
    setSubmitted(true);
    if (!valid) return focusFirstInvalid();
    // A new employee's plugin with a stdio MCP server runs a command on this server whenever a
    // session of the Agent starts: said, and confirmed, before the Agent is created.
    if (!confirmed && stdioSeeds.length > 0) {
      setStdioConfirmOpen(true);
      return;
    }
    const current = run.start();
    setRefused(undefined);
    setFailed(undefined);
    /** The new employee's id this press sent last. */
    let sent: string | null = null;
    try {
      // Another name is another person; the one before stands on the chart if they were hired.
      const landed =
        source === "new" && unsure !== null && unsure.name === name.trim()
          ? (await api.getOrgChart(projectId, orgId)).employees.find(
              (e) => e.agentId === unsure.agentId,
            )
          : undefined;
      // The box speaks the reader's currency; the chart file holds USD.
      const budgetUsd = toStoredUsd(budget, currency);
      const about = duties.trim();
      const says = description.trim() || about;
      const position: Omit<OrgHireRequest, "agentId" | "newAgent"> = {
        title: title.trim() || S.company.chart.defaultTitle,
        reportsTo: form.draft.reportsTo,
        ...(workspace.trim() ? { workspace: workspace.trim() } : {}),
        ...(budgetUsd !== null ? { budget: budgetUsd } : {}),
        ...(about ? { duties: about } : {}),
      };
      const hired =
        source === "existing"
          ? await api.hireOrgEmployee(projectId, orgId, {
              ...position,
              agentId,
              ...(nameHere.trim() ? { name: nameHere.trim() } : {}),
            })
          : (landed ??
            (await ids.create((made) => {
              sent = made;
              return api.hireOrgEmployee(projectId, orgId, {
                ...position,
                newAgent: {
                  agentId: made,
                  ...(name.trim() ? { name: name.trim() } : {}),
                  ...(says ? { description: says } : {}),
                  plugins,
                },
              });
            }, current)));
      // The hire stands from here on: a level that can't be written is said by itself.
      let levelFailed: unknown;
      if (source === "new" && level !== "") {
        await api
          .putAgentConfig(
            projectId,
            hired.agentId,
            { config: { model: { thinkingLevel: level as AgentModelConfigDto["thinkingLevel"] } } },
            null,
          )
          .catch((e: unknown) => (levelFailed = e));
      }
      // The hire opened the newcomer's desk session: re-read the organization's sessions so
      // the sidebar's 工位 row carries its real id straight away, rather than a row that
      // cannot be opened or bound until some later event happens to refresh the cache.
      void company.reloadOrgSessions();
      // The Agent is an employee now (and may be a new one): the Agent list carries every
      // employment mark the shell shows — the Agents page's delete button among them.
      void reloadAgents().catch(() => undefined);
      if (levelFailed === undefined) toast.success(S.company.chart.hired(hireName));
      else {
        const failure = failureOf(levelFailed, {
          what: "a new employee's thinking level could not be saved",
        });
        toastFailure({
          ...failure,
          text: S.company.chart.hiredWithoutLevel(hireName, failure.text),
        });
      }
      onHired();
      if (!current.left) {
        discardUnsaved(form.scope);
        onClose();
      }
    } catch (e) {
      const what = "an employee could not be hired";
      // A refusal (4xx) hired nobody, and its id may be somebody else's.
      const refusal = e instanceof ApiError && e.status >= 400 && e.status < 500;
      const learned =
        sent === null ? {} : { unsure: refusal ? null : { agentId: sent, name: name.trim() } };
      if (sent !== null && !refusal) onHired();
      if (current.left) {
        sayNotCreated(current, hireName, e, what, learned);
        return;
      }
      form.patch(learned);
      (ids.refusesTyped(e) ? setRefused : setFailed)(failureNode(e, { what }));
    } finally {
      run.end(current);
    }
  };

  return (
    <>
      <FormDialog
        open={open}
        onOpenChangeComplete={onOpenChangeComplete}
        title={
          chooseManager ? S.company.chart.hireEmployee : S.company.chart.hireTitle(manager.name)
        }
        // A hire under way holds nobody: closed meanwhile, its end is said in a toast.
        onRequestClose={() => run.leave(askClose, onClose)}
        action={chooseManager ? S.company.chart.hireAction : S.company.chart.hire}
        actionDisabled={busy}
        onAction={() => void hire()}
        busy={busy}
        closable
        wide
        failed={failed}
      >
        <FieldGroup className="gap-4">
          <RestoredDraft restored={form.restored} />
          {/* Always here, so that nothing moves the name when the Agents arrive. */}
          <Segmented
            aria-label={S.company.chart.hireSource}
            value={source}
            disabled={busy}
            onValueChange={(next) => form.patch({ source: next as HireDraft["source"] })}
            className="w-full"
          >
            <SegmentedItem value="new">{S.company.chart.hireNew}</SegmentedItem>
            <SegmentedItem value="existing">{S.company.chart.hireExisting}</SegmentedItem>
          </Segmented>
          {source === "existing" ? (
            <AgentField
              loading={agentsLoading}
              choices={candidates.map((a) => ({
                value: a.agentId,
                label: `${agentDisplayName(a)} (${a.agentId})`,
              }))}
              value={agentId}
              error={shown.agentId}
              onChange={(next) => form.patch({ agentId: next })}
            />
          ) : (
            // The name is all it takes: the id is made from it, and stands at the end of Details.
            <TextField
              label={S.company.chart.employeeName}
              value={name}
              maxLength={64}
              disabled={busy}
              error={shown.name}
              onChange={(next) => form.patch({ name: next })}
            />
          )}
          {/* Each field shows what applies while it stays empty. */}
          <DetailsFold needed={idError !== undefined || shown.budget !== undefined}>
            <FieldGroup className="gap-4">
              {source === "existing" && (
                <TextField
                  label={S.company.chart.nameHere}
                  value={nameHere}
                  maxLength={64}
                  disabled={busy}
                  info={S.company.chart.nameHereHint}
                  placeholder={picked !== undefined ? agentDisplayName(picked) : undefined}
                  onChange={(next) => form.patch({ nameHere: next })}
                />
              )}
              <TextField
                label={S.company.chart.employeeTitle}
                value={title}
                disabled={busy}
                placeholder={S.company.chart.defaultTitle}
                onChange={(next) => form.patch({ title: next })}
              />
              <SelectField
                label={S.company.chart.manager}
                value={form.draft.reportsTo}
                disabled={busy}
                items={employees.map((e) => ({
                  value: e.agentId,
                  label: `${e.name} · ${e.title}`,
                }))}
                onChange={(next) => form.patch({ reportsTo: next })}
              />
              <TextField
                label={S.company.chart.duties}
                rows={2}
                value={duties}
                disabled={busy}
                info={S.company.chart.dutiesHint}
                placeholder={S.company.chart.dutiesEmpty}
                onChange={(next) => form.patch({ duties: next })}
              />
              {source === "new" && (
                <TextField
                  label={S.company.chart.agentDescription}
                  value={description}
                  disabled={busy}
                  info={S.company.chart.agentDescriptionHint}
                  placeholder={S.company.chart.agentDescriptionEmpty}
                  onChange={(next) => form.patch({ description: next })}
                />
              )}
              {source === "new" && (
                <Field>
                  <FieldLabel
                    info={S.company.chart.pluginsHint}
                    infoSubject={S.company.chart.plugins}
                  >
                    {S.company.chart.plugins}
                  </FieldLabel>
                  <Popover open={pluginsOpen} onOpenChange={setPluginsOpen}>
                    <PopoverTrigger
                      render={
                        <Button
                          variant="outline"
                          aria-label={S.company.chart.plugins}
                          disabled={busy}
                          className="w-full justify-between font-normal"
                        />
                      }
                    >
                      <span
                        className={`min-w-0 truncate ${plugins.length === 0 ? "text-muted-foreground" : ""}`}
                      >
                        {plugins.length === 0
                          ? S.company.chart.pluginsPlaceholder
                          : S.company.chart.pluginsPicked(plugins.length)}
                      </span>
                      <ChevronDownIcon className="text-muted-foreground" />
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-md max-w-(--available-width) p-1">
                      <SkillPickList
                        skills={library ?? []}
                        selected={plugins}
                        onToggle={(plugin) =>
                          form.patch({ plugins: toggleSkillName(plugins, plugin) })
                        }
                        onSelectAll={(names) =>
                          form.patch({ plugins: addSkillNames(plugins, names) })
                        }
                        onSelectNone={(names) =>
                          form.patch({ plugins: removeSkillNames(plugins, names) })
                        }
                        emptyHint={
                          library === null ? S.common.loading : S.company.chart.pluginsEmpty
                        }
                        searchPlaceholder={S.plugins.searchPlaceholder}
                        noMatchHint={S.chat.pluginsNoMatch}
                      />
                    </PopoverContent>
                  </Popover>
                </Field>
              )}
              {/* Only with a model that has levels to choose from. */}
              {source === "new" && levels !== null && (
                <SelectField
                  label={S.chat.thinkingLevel}
                  value={level || PROJECT_LEVEL}
                  disabled={busy}
                  items={[
                    {
                      value: PROJECT_LEVEL,
                      label: S.company.chart.thinkingLevelDefault(
                        thinkingLevelName(levels.row, levels.effective ?? ""),
                      ),
                    },
                    ...pickerLevels(levels.row).map((value) => ({
                      value,
                      label: thinkingLevelName(levels.row, value),
                    })),
                  ]}
                  onChange={(next) => form.patch({ level: next === PROJECT_LEVEL ? "" : next })}
                />
              )}
              <MoneyPerMonthInput
                label={S.company.chart.budget}
                currency={currency}
                value={budget}
                placeholder={S.company.noBudget}
                info={S.company.chart.budgetHint}
                disabled={busy}
                {...(shown.budget !== undefined ? { error: shown.budget } : {})}
                onChange={(text) => form.patch({ budget: text })}
              />
              <TextField
                label={S.company.chart.workspace}
                mono
                value={workspace}
                disabled={busy}
                info={S.company.chart.workspaceHint}
                placeholder={hireAgentId}
                onChange={(next) => form.patch({ workspace: next })}
              />
              {source === "new" && (
                <MadeIdField
                  projectId={projectId}
                  kind="agent"
                  label={S.company.chart.agentId}
                  hint={S.company.chart.agentIdHint}
                  value={newId}
                  made={ids.value}
                  source={name.trim() || duties}
                  error={idError}
                  disabled={busy}
                  onChange={(next) => {
                    form.patch({ newId: next });
                    setRefused(undefined);
                  }}
                />
              )}
            </FieldGroup>
          </DetailsFold>
        </FieldGroup>
      </FormDialog>
      {/* Only a new Agent whose picked plugin brings a stdio MCP server asks before the hire: that
          server runs a command on this server whenever a session of the Agent starts, said here
          before the Agent is created, as Create Agent asks. Any other hire writes at once. */}
      <AlertDialog
        open={stdioConfirmOpen}
        onOpenChange={(next) => {
          if (!next) setStdioConfirmOpen(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <TerminalIcon />
            </AlertDialogMedia>
            <AlertDialogTitle>{S.company.chart.hireStdioQuestion(hireName)}</AlertDialogTitle>
          </AlertDialogHeader>
          <StdioDisclosure plugins={stdioSeeds} />
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setStdioConfirmOpen(false);
                void hire(true);
              }}
            >
              {S.company.chart.hire}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * What the thinking level reads before it offers anything: the Agent's own level ("" =
 * none), what that resolves to, the desk's pin ("" = none), and the model row the employee works
 * on (its desk model, else the Project default; undefined when neither is known), whose levels
 * the menu lists.
 */
interface ThinkingLevelReading {
  own: string;
  effective: string;
  pinned: string;
  row: ThinkingRow | undefined;
}

/** Stands for the Project's own level in the newcomer's list; no level has this name. */
const PROJECT_LEVEL = "project-default";

/**
 * The levels a new employee can start on: those of the model its desk will take (the organization's,
 * else the Project's default), and the Project's level, which applies unless one is picked. Null
 * while they are read, and for a model without levels. A reading that fails leaves the plain
 * levels: the hire waits for none.
 */
function useNewcomerLevels(projectId: string, orgId: string) {
  const [read, setRead] = useState<{
    row: ThinkingRow | undefined;
    effective: string;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.getChatDefaults(projectId, null).catch(() => null),
      api.getModels(projectId, null).catch(() => null),
      api.getOrganization(projectId, orgId).catch(() => null),
    ]).then(([defaults, models, org]) => {
      if (cancelled) return;
      const ref = org?.settings.model ?? models?.defaultModel;
      const row = ref ? models?.models.find((m) => sameModelRef(m, ref)) : undefined;
      if (!offersThinkingChoice(pickerLevels(row))) return;
      setRead({
        row,
        effective: menuLevel(row, effectiveThinkingLevel("", defaults?.thinkingLevel, row)),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, orgId]);
  return read;
}

/** Where the menu starts for a level in effect: the level it applies as, or the model's default for one the menu does not offer. */
const menuLevel = (row: ThinkingRow | undefined, effective: string): string => {
  const shown = appliedLevel(row, effective);
  const levels = pickerLevels(row);
  return levels.includes(shown) ? shown : modelDefaultLevel(row, levels);
};

/**
 * What the organization says about one person, in one form. Save writes only what changed; the picture
 * is written as it is picked. The CEO reports to nobody, and an employee whose Agent was deleted has
 * no level to set: the form leaves that field out.
 */
interface EmployeeEditDialogProps extends DialogPresenceProps {
  projectId: string;
  orgId: string;
  employee: OrgEmployeeItem;
  employees: readonly OrgEmployeeItem[];
  /** The organization's CEO, who has no manager to change. */
  ceo: boolean;
  onClose: () => void;
  /** Something was written: the caller re-reads the chart. */
  onChanged: () => void;
}

export function EmployeeEditDialog({
  projectId,
  orgId,
  employee,
  employees,
  ceo,
  onClose,
  onChanged,
  open,
  onOpenChangeComplete,
}: EmployeeEditDialogProps) {
  const { currency: shownCurrency } = useTheme();
  /** The currency the form was opened in: a number typed never changes its money. */
  const [currency] = useState(shownCurrency);
  const chart = S.company.chart;
  const missing = employee.agentMissing === true;
  const managers = managerCandidates(employees, employee.agentId);
  const form = useFormDraft(
    {
      name: employee.givenName ?? "",
      reportsTo: employee.reportsTo ?? "",
      budget: fromStoredUsd(employee.budget, currency),
    },
    { normalize: (d) => ({ ...d, name: d.name.trim(), budget: d.budget.trim() }) },
  );
  const { draft, baseline } = form;
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  /** A write that failed, said beside what it was for. */
  const [failure, setFailure] = useState<{ of: "picture" | "save"; text: ReactNode } | null>(null);

  // The thinking level lives in the Agent's config, the Project default stands in for an Agent
  // without one, and the desk Session may carry a pin of its own: all three are read before
  // anything is offered. Only the config is required; the other two degrade to "unknown". An
  // organization's employees are this server's Agents, so all three are read here.
  const [levels, setLevels] = useState<ThinkingLevelReading | null>(null);
  const [levelsFailed, setLevelsFailed] = useState<ReactNode>(undefined);
  /** The level picked here; null while it is left as it is. */
  const [picked, setPicked] = useState<string | null>(null);
  const deskId = employee.desk?.sessionId;
  useEffect(() => {
    if (missing) return;
    let cancelled = false;
    Promise.all([
      api.getAgentConfig(projectId, employee.agentId, null),
      api.getChatDefaults(projectId, null).catch(() => null),
      deskId === undefined ? null : api.getSession(deskId).catch(() => null),
      api.getModels(projectId, null).catch(() => null),
      api.getOrganization(projectId, orgId).catch(() => null),
    ]).then(
      ([config, defaults, desk, models, org]) => {
        if (cancelled) return;
        const own = config.config.model?.thinkingLevel ?? "";
        const pin = desk?.session.thinkingLevel ?? "";
        // The model the level applies to: the desk Session's, else the one a new desk would
        // take — the employee's own, the organization's, the Project default.
        const ref = desk
          ? { provider: desk.session.provider, modelId: desk.session.modelId }
          : (employee.model ?? org?.settings.model ?? models?.defaultModel);
        const row = ref ? models?.models.find((m) => sameModelRef(m, ref)) : undefined;
        setLevels({
          own,
          effective: effectiveThinkingLevel(own, defaults?.thinkingLevel, row),
          pinned: thinkingLevelLabel(S.chat.thinkingLevelNames, pin) === null ? "" : pin,
          row,
        });
      },
      (e: unknown) => {
        if (!cancelled)
          setLevelsFailed(
            failureNode(e, { what: "an employee's thinking level could not be read" }),
          );
      },
    );
    return () => {
      cancelled = true;
    };
    // The reading is the opening's: a re-read of the chart does not take the list away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee.agentId, projectId, orgId, deskId, missing]);
  const noLevels = levels !== null && !offersThinkingChoice(pickerLevels(levels.row));
  const storedLevel = levels === null ? "" : menuLevel(levels.row, levels.effective);
  const levelDirty = picked !== null && picked !== storedLevel;
  useUnsavedChanges(levelDirty, { scope: form.scope, discard: () => setPicked(null) });

  const dirty = form.dirty || levelDirty;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const budgetProblem = isBudgetText(draft.budget) ? undefined : chart.budgetHint;

  const run = async (of: "picture" | "save", work: () => Promise<unknown>, done?: () => void) => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
      onChanged();
      done?.();
    } catch (e) {
      setFailure({ of, text: failureNode(e, { what: "an employee could not be saved" }) });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!dirty || busy) return;
    setSubmitted(true);
    if (budgetProblem !== undefined) return focusFirstInvalid();
    const name = draft.name.trim();
    const budget = draft.budget.trim();
    void run(
      "save",
      async () => {
        if (form.dirty) {
          await api.patchOrgEmployee(projectId, orgId, employee.agentId, {
            ...(name !== baseline.name.trim() ? { name: name === "" ? null : name } : {}),
            ...(draft.reportsTo !== baseline.reportsTo ? { reportsTo: draft.reportsTo } : {}),
            ...(budget !== baseline.budget.trim() ? { budget: toStoredUsd(budget, currency) } : {}),
          });
          // Written, whatever becomes of the level below: a second Save sends only that.
          form.adopt(draft);
          // The page learns of it now: when the level fails, this part is saved all the same.
          if (levelDirty) onChanged();
        }
        if (levelDirty) {
          // The PUT carries only this key: the server merges it into the YAML, nothing else moves.
          await api.putAgentConfig(
            projectId,
            employee.agentId,
            {
              config: { model: { thinkingLevel: picked as AgentModelConfigDto["thinkingLevel"] } },
            },
            null,
          );
        }
      },
      () => {
        toast.success(chart.saved);
        onClose();
      },
    );
  };

  return (
    <FormDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      title={chart.editTitle(employee.name)}
      failed={failure?.of === "save" ? failure.text : null}
      onRequestClose={requestClose}
      action={S.common.save}
      actionDisabled={busy || !dirty}
      onAction={save}
      busy={busy}
    >
      <FieldGroup>
        <Field>
          <div className="flex items-center gap-3">
            <EmployeeAvatar id={employee.agentId} size={48} className="rounded-lg" />
            <AvatarPicker
              hasPicture={employee.avatarRev !== undefined}
              busy={busy}
              run={(work) => run("picture", work)}
              save={async (avatar) => {
                await api.putOrgEmployeeAvatar(projectId, orgId, employee.agentId, avatar);
              }}
              onError={(message) =>
                setFailure(message === null ? null : { of: "picture", text: message })
              }
            />
          </div>
          <FieldError>{failure?.of === "picture" ? failure.text : null}</FieldError>
        </Field>
        <TextField
          label={chart.employeeName}
          optional
          value={draft.name}
          maxLength={64}
          disabled={busy}
          placeholder={employee.agentId}
          info={chart.employeeNameHint(employee.agentId)}
          onChange={(name) => form.patch({ name })}
        />
        {!ceo && (
          <SelectField
            label={chart.manager}
            info={chart.reportsToHint}
            // A manager who is gone stands in no list: the box asks for one, not a bare id.
            value={managers.some((m) => m.agentId === draft.reportsTo) ? draft.reportsTo : ""}
            placeholder={chart.chooseManager}
            disabled={busy || managers.length === 0}
            items={managers.map((m) => ({ value: m.agentId, label: `${m.name} · ${m.title}` }))}
            error={managers.length === 0 ? chart.reportsToCycle : undefined}
            onChange={(reportsTo) => form.patch({ reportsTo })}
          />
        )}
        <MoneyPerMonthInput
          label={chart.budget}
          currency={currency}
          value={draft.budget}
          placeholder={S.company.noBudget}
          info={chart.budgetHint}
          optional
          disabled={busy}
          {...(submitted && budgetProblem !== undefined ? { error: budgetProblem } : {})}
          onChange={(budget) => form.patch({ budget })}
          // "No limit" empties the box: it sits beside the field it acts on.
          trailing={
            <Button
              variant="outline"
              disabled={busy || draft.budget.trim() === ""}
              onClick={() => form.patch({ budget: "" })}
            >
              {chart.clearBudget}
            </Button>
          }
        />
        {!missing && (
          <SelectField
            label={S.chat.thinkingLevel}
            info={chart.thinkingLevelInfo}
            value={noLevels ? "" : (picked ?? storedLevel)}
            disabled={busy || levels === null || noLevels}
            // A model with fewer than two levels has nothing to choose: its box says so, as wide
            // and as high as the list, so the form keeps its size when the answer arrives.
            placeholder={noLevels ? chart.thinkingLevelNoChoice : undefined}
            items={pickerLevels(levels?.row).map((level) => ({
              value: level,
              // Nothing set for this employee: the level in effect is the Project's.
              label:
                levels?.own === "" && level === storedLevel
                  ? chart.thinkingLevelDefault(thinkingLevelName(levels.row, level))
                  : thinkingLevelName(levels?.row, level),
            }))}
            error={levelsFailed}
            // Said when a level is picked, the moment it matters: read on opening, it would move the form.
            description={
              picked !== null && levels !== null && levels.pinned !== ""
                ? chart.thinkingLevelPinned(thinkingLevelName(levels.row, levels.pinned))
                : undefined
            }
            onChange={setPicked}
          />
        )}
      </FieldGroup>
    </FormDialog>
  );
}

/**
 * The desk renewal: one confirm that re-points the workspace and opens a fresh desk session there.
 * Confirming without touching the prefilled field is the plain renewal (desk-renew.ts decides); a
 * changed workspace is written first and its refusal lands under the field, leaving the desk alone. A
 * renewal that fails after that asks the page to reload, so the screen never disagrees with the file.
 */
interface DeskRenewDialogProps extends DialogPresenceProps {
  projectId: string;
  orgId: string;
  employee: OrgEmployeeItem;
  onClose: () => void;
  /** The workspace patch went through: the chart file changed and the page has to re-read it. */
  onChartChanged: () => void;
  /** Both writes went through; carries the new desk session's id. */
  onRenewed: (sessionId: string) => void;
}

export function DeskRenewDialog({
  projectId,
  orgId,
  employee,
  onClose,
  onChartChanged,
  onRenewed,
  open,
  onOpenChangeComplete,
}: DeskRenewDialogProps) {
  const form = useFormDraft(employee.workspace, { normalize: (value) => value.trim() });
  const workspace = form.draft;
  /** What the server refused about the workspace; cleared by the next keystroke. */
  const [error, setError] = useState<ReactNode>(undefined);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const plan = deskRenewPlan(employee.workspace, workspace);

  const confirm = async () => {
    if (busy) return;
    if (!plan.valid) {
      setError(S.company.chart.workspaceRequired);
      return focusFirstInvalid();
    }
    setBusy(true);
    let patched = false;
    try {
      if (plan.workspace !== null) {
        await api.patchOrgEmployee(projectId, orgId, employee.agentId, {
          workspace: plan.workspace,
        });
        patched = true;
      }
    } catch (e) {
      // A refused workspace is the field's own error, not a toast: the reader has to see it
      // beside the box they must fix. Its code is the server's; anything else is its message.
      setError(
        e instanceof ApiError && e.code === "invalid_workspace"
          ? S.company.chart.workspaceInvalid
          : failureNode(e, { what: "an employee's workspace could not be changed" }),
      );
      setBusy(false);
      return;
    }
    try {
      const desk = await api.renewOrgDesk(projectId, orgId, employee.agentId);
      toast.success(S.company.chart.renewed);
      // Saved: forget the form now, not at unmount. The page opens the new desk session next, and
      // the leave guard would hold that over a form with nothing left unsaved.
      discardUnsaved(form.scope);
      onRenewed(desk.sessionId);
    } catch (e) {
      toastApiError(e);
      if (patched) onChartChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      title={S.company.chart.renewDeskTitle(employee.name)}
      onRequestClose={requestClose}
      action={S.company.chart.renewDesk}
      actionDisabled={busy}
      onAction={() => void confirm()}
      busy={busy}
    >
      {/* What confirming does sits behind the field's "?": the title and the button already
          say a new desk session opens, and the only field is the workspace it writes. */}
      <TextField
        label={S.company.chart.workspace}
        required
        mono
        value={workspace}
        placeholder="."
        description={S.company.chart.workspaceHint}
        info={S.company.chart.renewDeskExplain}
        error={error}
        autoFocus
        onChange={(next) => {
          form.setDraft(next);
          setError(undefined);
        }}
      />
    </FormDialog>
  );
}
