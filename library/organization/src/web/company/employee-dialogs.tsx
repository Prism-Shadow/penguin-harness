/**
 * The org chart's personnel dialogs. Hire a subordinate — in two sections: the Agent (an
 * existing one of the Project, or a new one: id, name, description, plugins defaulting to
 * agent-company and agent-development) and the position (the employee's name, title, duties,
 * workspace, budget); the employee's profile — the name the organization calls it, written on
 * Save, and its picture, written as it is picked; the single-field edits, each showing the
 * current value first: budget (a monthly cap, typed in the reader's own currency and stored in
 * USD, or unbounded), reporting line (anyone outside the employee's own subtree) and thinking
 * level; and the desk renewal, which writes the workspace and opens a fresh desk session in one
 * confirm. Hire and Save write at once. Hire and Renew are always pressable and Save once the
 * value differs from the stored one; pressing one checks the form (the kit's Forms pattern):
 * each empty or malformed field says what to type under it, the caret goes to the first, and
 * nothing is sent; after that the fields are rechecked as they change. Optional fields say so. A hire asks first only when a new Agent's picked plugin
 * brings a stdio MCP server, showing the command it runs on this server. The renewal is its own
 * confirmation. Closing any of them with unsaved edits asks first.
 *
 * The thinking level is not the chart's: a desk reads it from the employee's Agent config at
 * every new model context, and a ticket session opens on it, so that config is what the edit
 * writes — the same write the development draft's picker makes. A level picked inside the desk
 * session pins only that session, which then no longer follows the config; the dialog says so
 * when the current desk is pinned.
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
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
  toast,
} from "@prismshadow/penguin-kit";
import { ChevronDownIcon, TerminalIcon } from "lucide-react";
import {
  discardUnsaved,
  useFormDraft,
  useGuardedClose,
  useUnsavedChanges,
} from "@prismshadow/penguin-ui";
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
  failureNode,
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
import type { ThinkingRow } from "@prismshadow/penguin-web/internal";

import {
  SkillPickList,
  addSkillNames,
  removeSkillNames,
  toggleSkillName,
  type PickableItem,
} from "@prismshadow/penguin-library-agent/web/skills";
import { StdioDisclosure, stdioServers } from "@prismshadow/penguin-library-plugin/web";

import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useCompany } from "./company-state";

import { MoneyPerMonthInput } from "./shared";
import { formatOrgMoney, fromStoredUsd, isBudgetText, toStoredUsd } from "./budget-input";
import { deskRenewPlan } from "./desk-renew";
import { EmployeeAvatar } from "./employee-avatar";
import { managerCandidates } from "./org-chart-tree";

/** The plugins a new employee starts with: the organization procedures and the development skills. */
const DEFAULT_EMPLOYEE_PLUGINS = ["agent-company", "agent-development"];

/** The open dialog's first field: a text box, a pick-one list or a switch of two, never a label's "?". */
function firstFormControl(): HTMLElement | null {
  return inOpenDialog(
    '[data-slot="dialog-body"] :is(input, textarea, [data-slot="select-trigger"], [data-slot="segmented-item"][tabindex="0"]):not([disabled])',
  );
}

/**
 * A text box with its title, the line under it (what to type; the error takes its place once
 * something typed is wrong), and the "?" when there is more to say.
 */
function TextField({
  label,
  value,
  onChange,
  required = false,
  optional = false,
  description,
  info,
  error,
  placeholder,
  maxLength,
  disabled = false,
  autoFocus = false,
  mono = false,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The control's own `required`, for assistive technology; nothing is drawn for it. */
  required?: boolean;
  /** Says "(optional)" after the label (the kit's Forms pattern). */
  optional?: boolean;
  description?: string;
  info?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  mono?: boolean;
  /** A textarea of this many rows instead of a one-line box. */
  rows?: number;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined && error !== null && error !== false;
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
    ...(maxLength !== undefined ? { maxLength } : {}),
    className: mono ? "font-mono" : undefined,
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
function SelectField({
  label,
  info,
  value,
  items,
  onChange,
  disabled = false,
  error,
}: {
  label: string;
  info?: ReactNode;
  value: string;
  items: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id} {...(info !== undefined ? { info, infoSubject: label } : {})}>
        {label}
      </FieldLabel>
      <Select
        items={items}
        value={value}
        disabled={disabled}
        onValueChange={(next) => onChange(String(next ?? ""))}
      >
        <SelectTrigger
          id={id}
          aria-invalid={invalid || undefined}
          {...(invalid ? { "aria-describedby": under } : {})}
          className="w-full"
        >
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
      <FieldError id={under}>{invalid ? error : null}</FieldError>
    </Field>
  );
}

/** An Agent of the Project to hire as it is: the kit's Combobox, typed into to find one. */
interface AgentChoice {
  value: string;
  label: string;
}

function AgentField({
  choices,
  value,
  error,
  onChange,
}: {
  choices: readonly AgentChoice[];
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
          {...(error !== undefined ? { "aria-describedby": under } : {})}
          placeholder={none ? S.company.chart.noAgentsLeft : S.company.chart.agentSearch}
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
  wide = false,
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
  wide?: boolean;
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
        <DialogFooter>
          <Button variant="outline" onClick={onRequestClose} disabled={busy}>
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

/**
 * A personnel dialog's form, mounted while the dialog is open and kept through its exit
 * (`DialogPresence`), so every opening starts from a fresh form and every close plays the kit's
 * modal exit. The caller's own `onOpenChangeComplete`, when it keeps the dialog mounted as well,
 * hears the same end.
 */
function FormPresence({
  open,
  onOpenChangeComplete,
  children,
}: {
  open: boolean;
  onOpenChangeComplete?: ((open: boolean) => void) | undefined;
  children: (presence: Required<DialogPresenceProps>) => ReactNode;
}) {
  return (
    <DialogPresence when={open}>
      {(_, presence) =>
        children({
          open: presence.open,
          onOpenChangeComplete: (next) => {
            presence.onOpenChangeComplete(next);
            onOpenChangeComplete?.(next);
          },
        })
      }
    </DialogPresence>
  );
}

/** The hire form's fields, as typed. */
interface HireDraft {
  source: "existing" | "new";
  agentId: string;
  newId: string;
  newName: string;
  newDescription: string;
  plugins: string[];
  /** What the organization calls the employee; for a new Agent its name stands in when empty. */
  employeeName: string;
  title: string;
  reportsTo: string;
  duties: string;
  workspace: string;
  budget: string;
}

interface HireDialogProps extends DialogPresenceProps {
  open: boolean;
  projectId: string;
  orgId: string;
  /** The employee the new hire reports to; with `chooseManager`, the one the form opens on. */
  manager: OrgEmployeeItem;
  /** Opened for the whole company rather than from one person: the form asks whom to report to. */
  chooseManager?: boolean;
  employees: readonly OrgEmployeeItem[];
  onClose: () => void;
  onHired: () => void;
}

export function HireDialog({ open, onOpenChangeComplete, ...props }: HireDialogProps) {
  const [library, setLibrary] = useState<HirePluginItem[] | null>(null);

  // The plugin library is fetched the first time the dialog opens, for the picker.
  useEffect(() => {
    if (!open || library !== null) return;
    let cancelled = false;
    void api
      .getPluginLibrary(null)
      .then((res) => {
        if (cancelled) return;
        setLibrary(res.groups.flatMap((g) => g.plugins));
      })
      .catch(() => {
        if (!cancelled) setLibrary([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, library]);

  // The form is mounted only while the dialog is open (and through its exit), so every opening
  // starts blank.
  return (
    <FormPresence open={open} onOpenChangeComplete={onOpenChangeComplete}>
      {(presence) => <HireForm {...props} {...presence} library={library} />}
    </FormPresence>
  );
}

function HireForm({
  projectId,
  orgId,
  manager,
  chooseManager = false,
  employees,
  onClose,
  onHired,
  library,
  open,
  onOpenChangeComplete,
}: Omit<HireDialogProps, "open"> &
  Required<DialogPresenceProps> & { library: HirePluginItem[] | null }) {
  const { agents, reloadAgents } = useProject();
  const { currency } = useTheme();
  const company = useCompany();

  /** Agents of the Project not yet in the organization; never the system Agent, which takes no work. */
  const employed = new Set(employees.map((e) => e.agentId));
  const candidates = agents.filter((a) => isConversationAgent(a) && !employed.has(a.agentId));

  // Where the form opens: an existing Agent when there is one to pick, else a new one.
  const [opening] = useState<HireDraft>(() => ({
    source: candidates.length > 0 ? "existing" : "new",
    agentId: candidates[0]?.agentId ?? "",
    newId: "",
    newName: "",
    newDescription: "",
    plugins: DEFAULT_EMPLOYEE_PLUGINS,
    employeeName: "",
    title: "",
    reportsTo: manager.agentId,
    duties: "",
    workspace: "",
    budget: "",
  }));
  const form = useFormDraft(opening, {
    normalize: (d) => ({
      ...d,
      newId: d.newId.trim(),
      newName: d.newName.trim(),
      newDescription: d.newDescription.trim(),
      plugins: [...d.plugins].sort(),
      employeeName: d.employeeName.trim(),
      title: d.title.trim(),
      duties: d.duties.trim(),
      workspace: d.workspace.trim(),
      budget: d.budget.trim(),
    }),
  });
  const { source, agentId, newId, newName, newDescription, plugins } = form.draft;
  const { employeeName, title, duties, workspace, budget } = form.draft;
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Hiring waits on the confirmation a new Agent's stdio MCP server asks for: the command it runs on this server. */
  const [stdioConfirmOpen, setStdioConfirmOpen] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });

  const picked = agents.find((a) => a.agentId === agentId);
  // Left empty, the server partitions the shared workspace by Agent id, so the placeholder
  // shows the directory this hire will actually get rather than the root, which is nobody's desk.
  const hireAgentId = (source === "existing" ? agentId : newId.trim()) || ".";
  const hireName =
    source === "existing"
      ? picked !== undefined
        ? agentDisplayName(picked)
        : agentId
      : newName.trim() || newId.trim();

  // Checked on Hire (the kit's Forms pattern); after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const idBroken = newId.trim() !== "" && !SEMANTIC_ID_PATTERN.test(newId.trim());
  const budgetBroken = !isBudgetText(budget);
  const problems = {
    agentId: source === "existing" && agentId === "" ? S.company.chart.agentRequired : undefined,
    newId:
      source !== "new"
        ? undefined
        : newId.trim() === ""
          ? S.company.chart.agentIdRequired
          : idBroken
            ? S.company.chart.agentIdHint
            : undefined,
    title: title.trim() === "" ? S.company.chart.titleRequired : undefined,
    budget: budgetBroken ? S.company.chart.budgetHint : undefined,
  };
  const valid = Object.values(problems).every((p) => p === undefined);
  const shown: Partial<typeof problems> = submitted ? problems : {};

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
    setBusy(true);
    try {
      // The box speaks the reader's currency; the chart file holds USD.
      const budgetUsd = toStoredUsd(budget, currency);
      const body: OrgHireRequest = {
        ...(employeeName.trim() ? { name: employeeName.trim() } : {}),
        title: title.trim(),
        reportsTo: form.draft.reportsTo,
        ...(source === "existing"
          ? { agentId }
          : {
              newAgent: {
                agentId: newId.trim(),
                ...(newName.trim() ? { name: newName.trim() } : {}),
                ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
                plugins,
              },
            }),
        ...(workspace.trim() ? { workspace: workspace.trim() } : {}),
        ...(budgetUsd !== null ? { budget: budgetUsd } : {}),
        ...(duties.trim() ? { duties: duties.trim() } : {}),
      };
      await api.hireOrgEmployee(projectId, orgId, body);
      // The hire opened the newcomer's desk session: re-read the organization's sessions so
      // the sidebar's 工位 row carries its real id straight away, rather than a row that
      // cannot be opened or bound until some later event happens to refresh the cache.
      void company.reloadOrgSessions();
      // The Agent is an employee now (and may be a new one): the Agent list carries every
      // employment mark the shell shows — the Agents page's delete button among them.
      void reloadAgents().catch(() => undefined);
      toast.success(S.company.chart.hired(hireName));
      setStdioConfirmOpen(false);
      onHired();
    } catch (e) {
      setStdioConfirmOpen(false);
      toastApiError(e);
    } finally {
      setBusy(false);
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
        onRequestClose={requestClose}
        action={chooseManager ? S.company.chart.hireAction : S.company.chart.hire}
        actionDisabled={busy}
        onAction={() => void hire()}
        busy={busy}
        wide
      >
        <FieldGroup>
          <FieldSet>
            <FieldLegend>{S.company.chart.hireAgentSection}</FieldLegend>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel>{S.company.chart.hireSource}</FieldLabel>
                <Segmented
                  aria-label={S.company.chart.hireSource}
                  value={source}
                  onValueChange={(next) =>
                    // Turning to an existing Agent picks the first one still free, so the
                    // field never shows a choice the form does not hold.
                    form.patch(
                      next === "existing" && !candidates.some((a) => a.agentId === agentId)
                        ? { source: "existing", agentId: candidates[0]?.agentId ?? "" }
                        : { source: next as HireDraft["source"] },
                    )
                  }
                  className="w-full"
                >
                  <SegmentedItem value="existing">{S.company.chart.hireExisting}</SegmentedItem>
                  <SegmentedItem value="new">{S.company.chart.hireNew}</SegmentedItem>
                </Segmented>
              </Field>
              {source === "existing" ? (
                <AgentField
                  choices={candidates.map((a) => ({
                    value: a.agentId,
                    label: `${agentDisplayName(a)} (${a.agentId})`,
                  }))}
                  value={agentId}
                  error={shown.agentId}
                  onChange={(next) => form.patch({ agentId: next })}
                />
              ) : (
                <>
                  <TextField
                    label={S.company.chart.agentId}
                    required
                    mono
                    value={newId}
                    description={S.company.chart.agentIdHint}
                    {...(shown.newId !== undefined ? { error: shown.newId } : {})}
                    onChange={(next) => form.patch({ newId: next })}
                  />
                  <TextField
                    label={S.company.chart.agentName}
                    optional
                    value={newName}
                    info={S.company.chart.agentNameHint}
                    onChange={(next) => form.patch({ newName: next })}
                  />
                  <TextField
                    label={S.company.chart.agentDescription}
                    optional
                    rows={2}
                    value={newDescription}
                    onChange={(next) => form.patch({ newDescription: next })}
                  />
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
                      <PopoverContent
                        align="start"
                        className="w-[26rem] max-w-(--available-width) p-1"
                      >
                        <SkillPickList
                          skills={library ?? []}
                          selected={plugins}
                          onToggle={(name) =>
                            form.patch({ plugins: toggleSkillName(plugins, name) })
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
                </>
              )}
            </FieldGroup>
          </FieldSet>
          <FieldSeparator />
          <FieldSet>
            <FieldLegend>{S.company.chart.hirePositionSection}</FieldLegend>
            <FieldGroup className="gap-4">
              <TextField
                label={S.company.chart.employeeName}
                optional
                value={employeeName}
                maxLength={64}
                description={S.company.chart.employeeNameHireHint}
                onChange={(next) => form.patch({ employeeName: next })}
              />
              <TextField
                label={S.company.chart.employeeTitle}
                required
                value={title}
                placeholder={S.company.chart.employeeTitlePlaceholder}
                {...(shown.title !== undefined ? { error: shown.title } : {})}
                onChange={(next) => form.patch({ title: next })}
              />
              {chooseManager && (
                <SelectField
                  label={S.company.chart.manager}
                  value={form.draft.reportsTo}
                  items={employees.map((e) => ({
                    value: e.agentId,
                    label: `${e.name} · ${e.title}`,
                  }))}
                  onChange={(next) => form.patch({ reportsTo: next })}
                />
              )}
              <TextField
                label={S.company.chart.duties}
                optional
                rows={2}
                value={duties}
                info={S.company.chart.dutiesHint}
                onChange={(next) => form.patch({ duties: next })}
              />
              <TextField
                label={S.company.chart.workspace}
                optional
                mono
                value={workspace}
                description={S.company.chart.workspaceHint}
                placeholder={hireAgentId}
                onChange={(next) => form.patch({ workspace: next })}
              />
              <MoneyPerMonthInput
                label={S.company.chart.budget}
                currency={currency}
                value={budget}
                placeholder={S.company.noBudget}
                info={S.company.chart.budgetHint}
                optional
                {...(shown.budget !== undefined ? { error: shown.budget } : {})}
                onChange={(text) => form.patch({ budget: text })}
              />
            </FieldGroup>
          </FieldSet>
        </FieldGroup>
      </FormDialog>
      {/* Only a new Agent whose picked plugin brings a stdio MCP server asks before the hire: that
          server runs a command on this server whenever a session of the Agent starts, said here
          before the Agent is created, as Create Agent asks. Any other hire writes at once. */}
      <AlertDialog
        open={stdioConfirmOpen}
        onOpenChange={(next) => {
          if (!next && !busy) setStdioConfirmOpen(false);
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
            <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void hire(true)}>
              {busy && <Spinner />}
              {S.company.chart.hire}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Which single-field edit a dialog performs. */
export type EmployeeEdit = "budget" | "reportsTo" | "thinkingLevel";

/**
 * What the thinking-level edit reads before it offers anything: the Agent's own level ("" =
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

/**
 * A level as the reader sees it on the employee's model: the level it applies as there, by the
 * name the model's picker gives it (thinkingLevelName).
 */
const levelName = (row: ThinkingRow | undefined, level: string): string =>
  thinkingLevelName(row, level);

/** Where the menu starts for a level in effect: the level it applies as, or the model's default for one the menu does not offer. */
const menuLevel = (row: ThinkingRow | undefined, effective: string): string => {
  const shown = appliedLevel(row, effective);
  const levels = pickerLevels(row);
  return levels.includes(shown) ? shown : modelDefaultLevel(row, levels);
};

/** The single-field edit's typing: what its close asks about. */
const EMPLOYEE_EDIT_SCOPE = "employee-edit";

export function EmployeeEditDialog({
  edit,
  projectId,
  orgId,
  employee,
  employees,
  onClose,
  onSaved,
  open = true,
  onOpenChangeComplete,
}: DialogPresenceProps & {
  /** Null closes the dialog. */
  edit: EmployeeEdit | null;
  projectId: string;
  orgId: string;
  employee: OrgEmployeeItem;
  employees: readonly OrgEmployeeItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { currency } = useTheme();
  const managers = managerCandidates(employees, employee.agentId);
  /** The thinking-level edit's reading; null while it loads (or for the other edits). */
  const [levels, setLevels] = useState<ThinkingLevelReading | null>(null);
  /** The thinking-level edit before its reading has landed: nothing to offer, edit or save yet. */
  const reading = edit === "thinkingLevel" && levels === null;
  /**
   * What the field opens with: the stored budget in the reader's currency, the current manager,
   * or the level in effect once it has been read.
   */
  const opening =
    edit === "budget"
      ? fromStoredUsd(employee.budget, currency)
      : edit === "thinkingLevel"
        ? levels === null
          ? ""
          : menuLevel(levels.row, levels.effective)
        : (employee.reportsTo ?? managers[0]?.agentId ?? "");
  const [value, setValue] = useState(opening);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (edit === null) return;
    setValue(opening);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, employee]);

  // The thinking level lives in the Agent's config, the Project default stands in for an Agent
  // without one, and the desk Session may carry a pin of its own: all three are read before
  // anything is offered. Only the config is required; the other two degrade to "unknown". An
  // organization's employees are this server's Agents, so all three are read here.
  useEffect(() => {
    if (edit !== "thinkingLevel") return;
    setLevels(null);
    let cancelled = false;
    const deskId = employee.desk?.sessionId;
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
        const effective = effectiveThinkingLevel(own, defaults?.thinkingLevel, row);
        setLevels({
          own,
          effective,
          pinned: thinkingLevelLabel(S.chat.thinkingLevelNames, pin) === null ? "" : pin,
          row,
        });
        setValue(menuLevel(row, effective));
      },
      (e: unknown) => {
        if (cancelled) return;
        toastApiError(e);
        onClose();
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, employee, projectId]);

  // The level has been read and its list is live: it takes the focus the dialog was holding.
  useEffect(() => {
    if (edit !== "thinkingLevel" || reading) return;
    const frame = requestAnimationFrame(() => {
      const popup = inOpenDialog('[data-slot="dialog-content"]');
      if (popup !== null && document.activeElement === popup) firstFormControl()?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [edit, reading]);

  /** The field holds an edit; a closed dialog, or a level still being read, holds none. */
  const dirty = edit !== null && !reading && value.trim() !== opening.trim();
  useUnsavedChanges(dirty, { scope: EMPLOYEE_EDIT_SCOPE, discard: () => setValue(opening) });
  const requestClose = useGuardedClose(onClose, EMPLOYEE_EDIT_SCOPE, { locked: busy });
  /** What is wrong with the value as it stands; said under the field once Save was pressed. */
  const problem =
    edit === "budget" && !isBudgetText(value)
      ? S.company.chart.budgetHint
      : edit === "reportsTo" && !managers.some((m) => m.agentId === value)
        ? S.company.chart.reportsToCycle
        : undefined;
  const [submitted, setSubmitted] = useState(false);
  const shownProblem = submitted ? problem : undefined;

  const managerName = (id: string) => employees.find((e) => e.agentId === id)?.name ?? id;
  const title =
    edit === "budget"
      ? S.company.chart.budgetTitle(employee.name)
      : edit === "thinkingLevel"
        ? S.company.chart.thinkingLevelTitle(employee.name)
        : S.company.chart.reportsToTitle(employee.name);

  const save = async () => {
    if (edit === null || reading || !dirty || busy) return;
    setSubmitted(true);
    if (problem !== undefined) return focusFirstInvalid();
    setBusy(true);
    try {
      if (edit === "thinkingLevel") {
        // The PUT carries only this key: the server merges it into the YAML, nothing else moves.
        await api.putAgentConfig(
          projectId,
          employee.agentId,
          { config: { model: { thinkingLevel: value as AgentModelConfigDto["thinkingLevel"] } } },
          null,
        );
        toast.success(S.common.saved);
      } else {
        await api.patchOrgEmployee(
          projectId,
          orgId,
          employee.agentId,
          edit === "budget" ? { budget: toStoredUsd(value, currency) } : { reportsTo: value },
        );
        toast.success(S.company.chart.saved);
      }
      onSaved();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open && edit !== null}
      onOpenChangeComplete={onOpenChangeComplete}
      title={title}
      description={S.company.chart.currentValue(
        edit === "budget"
          ? employee.budget === undefined
            ? S.company.noBudget
            : formatOrgMoney(employee.budget, currency)
          : edit === "reportsTo"
            ? employee.reportsTo === null
              ? "—"
              : managerName(employee.reportsTo)
            : levels === null
              ? "…"
              : levels.own === ""
                ? S.company.chart.thinkingLevelDefault(levelName(levels.row, levels.effective))
                : levelName(levels.row, levels.own),
      )}
      onRequestClose={requestClose}
      action={S.common.save}
      actionDisabled={busy || reading || !dirty}
      onAction={() => void save()}
      busy={busy}
    >
      {edit === "budget" && (
        <MoneyPerMonthInput
          label={S.company.chart.budget}
          currency={currency}
          value={value}
          placeholder={S.company.noBudget}
          info={S.company.chart.budgetHint}
          optional
          {...(shownProblem !== undefined ? { error: shownProblem } : {})}
          autoFocus
          onChange={setValue}
          // "No limit" empties the box: it sits beside the field it acts on.
          trailing={
            <Button
              variant="outline"
              disabled={busy || value.trim() === ""}
              onClick={() => setValue("")}
            >
              {S.company.chart.clearBudget}
            </Button>
          }
        />
      )}
      {edit === "reportsTo" && (
        <SelectField
          label={S.company.chart.manager}
          info={S.company.chart.reportsToHint}
          value={value}
          items={managers.map((m) => ({ value: m.agentId, label: `${m.name} · ${m.title}` }))}
          {...(shownProblem !== undefined
            ? { error: shownProblem }
            : managers.length === 0
              ? { error: S.company.chart.reportsToCycle }
              : {})}
          onChange={setValue}
        />
      )}
      {edit === "thinkingLevel" && (
        <FieldGroup className="gap-3">
          {/* A model with fewer than two levels has nothing to choose: say so instead of a menu. */}
          {levels !== null && !offersThinkingChoice(pickerLevels(levels.row)) ? (
            <FieldDescription>{S.company.chart.thinkingLevelNoChoice}</FieldDescription>
          ) : (
            <SelectField
              label={S.chat.thinkingLevel}
              info={S.company.chart.thinkingLevelInfo}
              value={value}
              disabled={levels === null}
              items={pickerLevels(levels?.row).map((level) => ({
                value: level,
                label: levelName(levels?.row, level),
              }))}
              onChange={setValue}
            />
          )}
          {levels !== null && levels.pinned !== "" && (
            <FieldDescription>
              {S.company.chart.thinkingLevelPinned(levelName(levels.row, levels.pinned))}
            </FieldDescription>
          )}
        </FieldGroup>
      )}
    </FormDialog>
  );
}

/**
 * What the organization calls an employee, and what it looks like: the chart entry's `name`
 * and the picture in the organization's `avatars/`. Both are the organization's, not the
 * Agent's — the same Agent may be someone else elsewhere. The picture is written as it is
 * picked (the picker re-encodes it to fit, like a person's own): direct manipulation, with
 * nothing to review first. Restore default asks first, since it deletes the picture. The name
 * is typed, so it waits for Save, live only while the trimmed name differs from the stored one;
 * closing with an unsaved name asks first, and nothing closes the dialog while a write is in
 * flight.
 */
interface EmployeeProfileDialogProps extends DialogPresenceProps {
  open: boolean;
  projectId: string;
  orgId: string;
  employee: OrgEmployeeItem;
  onClose: () => void;
  /** The name or the picture was written: the caller re-reads the chart. */
  onChanged: () => void;
}

export function EmployeeProfileDialog({
  open,
  onOpenChangeComplete,
  ...props
}: EmployeeProfileDialogProps) {
  // Mounted only while open (and through its exit), so every opening starts from the stored name;
  // a re-read of the chart, which a picture write triggers, leaves a name still being typed alone.
  return (
    <FormPresence open={open} onOpenChangeComplete={onOpenChangeComplete}>
      {(presence) => <EmployeeProfileForm key={props.employee.agentId} {...props} {...presence} />}
    </FormPresence>
  );
}

function EmployeeProfileForm({
  projectId,
  orgId,
  employee,
  onClose,
  onChanged,
  open,
  onOpenChangeComplete,
}: Omit<EmployeeProfileDialogProps, "open"> & Required<DialogPresenceProps>) {
  /** The typed name against the stored one; trimmed before comparing, as Save stores it. */
  const form = useFormDraft(employee.givenName ?? "", { normalize: (value) => value.trim() });
  const name = form.draft;
  const [error, setError] = useState<ReactNode>(undefined);
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });

  const run = async (work: () => Promise<unknown>, done?: () => void) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      onChanged();
      done?.();
    } catch (e) {
      setError(failureNode(e, { what: "an employee's profile could not be saved" }));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!form.dirty || busy) return;
    void run(
      () =>
        api.patchOrgEmployee(projectId, orgId, employee.agentId, {
          name: name.trim() === "" ? null : name.trim(),
        }),
      () => {
        toast.success(S.company.chart.saved);
        onClose();
      },
    );
  };

  return (
    <FormDialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      title={S.company.chart.profileTitle(employee.name)}
      onRequestClose={requestClose}
      action={S.common.save}
      actionDisabled={busy || !form.dirty}
      onAction={save}
      busy={busy}
    >
      <FieldGroup className="gap-4">
        <div className="flex items-center gap-3">
          <EmployeeAvatar id={employee.agentId} size={48} className="rounded-lg" />
          <AvatarPicker
            hasPicture={employee.avatarRev !== undefined}
            busy={busy}
            run={(work) => run(work)}
            save={async (avatar) => {
              await api.putOrgEmployeeAvatar(projectId, orgId, employee.agentId, avatar);
            }}
            onError={(message) => setError(message ?? undefined)}
          />
        </div>
        <TextField
          label={S.company.chart.employeeName}
          optional
          value={name}
          maxLength={64}
          disabled={busy}
          placeholder={employee.agentId}
          description={S.company.chart.employeeNameHint(employee.agentId)}
          {...(error !== undefined ? { error } : {})}
          onChange={(next) => {
            form.setDraft(next);
            setError(undefined);
          }}
        />
      </FieldGroup>
    </FormDialog>
  );
}

/**
 * The desk renewal: one confirm that both re-points the workspace and opens a fresh desk
 * session.
 *
 * The two were separate menu rows, but the pair a reader wants is "give this employee a
 * different working directory, then start its desk over there" — a workspace change reaches
 * the employee at its next desk session anyway. The field is prefilled with the current spec,
 * so confirming without touching it is the plain renewal (desk-renew.ts decides); a changed
 * spec is written first and its 400 lands under the field, leaving the desk alone. A renewal
 * that fails after the chart was already rewritten keeps the dialog open and asks the page to
 * reload, so what is on screen never disagrees with the file.
 */
interface DeskRenewDialogProps extends DialogPresenceProps {
  open: boolean;
  projectId: string;
  orgId: string;
  employee: OrgEmployeeItem;
  onClose: () => void;
  /** The workspace patch went through: the chart file changed and the page has to re-read it. */
  onChartChanged: () => void;
  /** Both writes went through; carries the new desk session's id. */
  onRenewed: (sessionId: string) => void;
}

export function DeskRenewDialog({ open, onOpenChangeComplete, ...props }: DeskRenewDialogProps) {
  // Mounted only while open (and through its exit), so the field starts from the current spec
  // every time.
  return (
    <FormPresence open={open} onOpenChangeComplete={onOpenChangeComplete}>
      {(presence) => <DeskRenewForm {...props} {...presence} />}
    </FormPresence>
  );
}

/**
 * The renewal is valid untouched (a plain renewal), so its button is always pressable; pressed
 * with the field emptied, it says what to type under it. A changed workspace is an edit, which a
 * close asks about.
 */
function DeskRenewForm({
  projectId,
  orgId,
  employee,
  onClose,
  onChartChanged,
  onRenewed,
  open,
  onOpenChangeComplete,
}: Omit<DeskRenewDialogProps, "open"> & Required<DialogPresenceProps>) {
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
        {...(error !== undefined ? { error } : {})}
        autoFocus
        onChange={(next) => {
          form.setDraft(next);
          setError(undefined);
        }}
      />
    </FormDialog>
  );
}
