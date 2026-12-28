/**
 * The add dialog: one way to put machines on this page, in the shape of the other add and import
 * dialogs — a title, one plain line saying what happens, a tab per way in, and a footer.
 *
 * - From the ssh config: the hosts this server's ssh config declares that are not on the page yet,
 *   one per row with a box to tick — the name, and muted beside it how its block reaches it
 *   (`user@host:port`) — under a search box. With nothing left to add, the tab says so and points
 *   at the other one.
 * - Fill in by hand: a new host — name, host, user name, port (22 unless said), and how it signs
 *   in: a private key (the default) or a password, which the server stores for it — which the
 *   server writes into its ssh config before adding it. Each field's hint says what it wants in
 *   the muted ink; only a value that is wrong is said in the danger ink, under its field, as it is
 *   typed — a name the page or the config already has among them.
 *
 * The footer: Cancel and Add, and a box ticked from the start, "Install and connect right after
 * adding". Ticked, Add enables the machines (`use`: install, start, connect, hand over the Model
 * config), and their cards show the progress; unticked, it only puts them on the page, each card
 * offering Enable. Add is always pressable (the kit's Forms pattern): with no host ticked it says
 * so under the list, and with the host form incomplete each wrong field says what to type; Enter
 * does not press it.
 *
 * The dialog is one form, as every dialog that creates a record is: the hosts ticked, the host
 * typed in and the box are its draft (the search and the tab are not), so closing it with any of
 * them changed asks first, and nothing closes it while Add is in flight.
 *
 * The parts are kit compositions (`Tabs`, `SearchInput`, `Checkbox`, `Field`, `Alert`, `Dialog`);
 * `AddMachineBody` and `AddMachineFooter` are pure functions of their props; the dialog around
 * them holds the state, reads the hosts' lines once when it opens, and makes the requests.
 */
import { useEffect, useState, type ReactNode } from "react";
import type {
  MachinesResponse,
  MachinesUseResponse,
  SshHostSummary,
} from "@prismshadow/penguin-library-machine/contract";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
  SearchInput,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, InfoIcon, PenLineIcon, PlusIcon } from "lucide-react";
import {
  api,
  ApiError,
  S,
  failureNode,
  focusFirstInvalid,
  inOpenDialog,
} from "@prismshadow/penguin-web/internal";
import { ADD_TABS, addPlan, hostRows, type AddTab, type HostRow } from "./add-machine-view";
import { highlightSegments } from "./machines-match";
import {
  HostFields,
  NEW_HOST_FORM,
  hasErrors,
  hostErrorText,
  hostRequest,
  normalizeHostForm,
  shownErrors,
  validateHostForm,
  type HostErrors,
  type HostField,
  type HostForm,
  type SignIn,
} from "./ssh-host-dialog";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

export interface AddMachineBodyProps {
  tab: AddTab;
  onTab: (tab: AddTab) => void;
  /** The first tab's rows: the hosts not on the page yet that match the search. */
  rows: readonly HostRow[];
  /** How many hosts there are to offer before the search narrows them. */
  offered: number;
  query: string;
  onQuery: (query: string) => void;
  /** The ticked hosts, by machine id. */
  picked: ReadonlySet<string>;
  onPick: (id: string) => void;
  form: HostForm;
  /** What the fields say: each malformed value, or a name already taken, under its field. */
  errors: HostErrors;
  /** Add pressed with nothing ticked on the first tab: said under the list. */
  pickError?: string | undefined;
  onField: (field: HostField, value: string) => void;
  onSignIn: (signIn: SignIn) => void;
}

/**
 * One host to tick: the whole row toggles. The server icon leads it, the name follows — the
 * search's matched characters in the strong ink, the rest muted — with how its block reaches it
 * muted beside it, and a badge at the end when another Project already installed it (no
 * transfer then).
 */
function HostRowItem({
  row,
  on,
  onPick,
}: {
  row: HostRow;
  on: boolean;
  onPick: (id: string) => void;
}) {
  const { machine } = row;
  const segments =
    row.positions.length === 0 ? [] : highlightSegments(machine.alias, row.positions);
  const id = `add-host-${machine.id}`;
  return (
    // A choice card (the kit Field page's choice card): the whole card is the box's label.
    <FieldLabel htmlFor={id} data-host={machine.alias} data-picked={on ? "true" : "false"}>
      <Field orientation="horizontal">
        <Checkbox id={id} checked={on} onCheckedChange={() => onPick(machine.id)} />
        <FieldContent>
          <FieldTitle className="font-mono break-all">
            {segments.length === 0
              ? machine.alias
              : segments.map((segment, i) => (
                  <span key={i} className={segment.hit ? undefined : "text-muted-foreground"}>
                    {segment.text}
                  </span>
                ))}
          </FieldTitle>
          {row.reach !== null && (
            <FieldDescription className="font-mono break-all">{row.reach}</FieldDescription>
          )}
        </FieldContent>
        {machine.elsewhere !== undefined && (
          <Badge variant="outline">
            {S.machines.addDialog.elsewhere(machine.elsewhere.version)}
          </Badge>
        )}
      </Field>
    </FieldLabel>
  );
}

/**
 * The first tab: a search over the hosts not on the page yet, and a row to tick per host. With
 * nothing left in the config, one muted line and a button to the other tab; a search that matches
 * nothing says so.
 */
function ConfigPanel({
  rows,
  offered,
  query,
  onQuery,
  picked,
  onPick,
  onTab,
  pickError,
}: Pick<
  AddMachineBodyProps,
  "rows" | "offered" | "query" | "onQuery" | "picked" | "onPick" | "onTab" | "pickError"
>) {
  const a = S.machines.addDialog;
  if (offered === 0) {
    // Nothing left in the config: the other tab is how a machine gets here.
    return (
      <div data-empty="no-hosts" className="flex flex-col items-start gap-3 py-2">
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {a.noHosts}
        </p>
        <Button size="sm" variant="outline" data-action="to-manual" onClick={() => onTab("manual")}>
          <PenLineIcon />
          {a.tabs.manual}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <SearchInput
        value={query}
        onValueChange={onQuery}
        placeholder={a.search}
        aria-label={a.search}
      />
      {rows.length === 0 ? (
        <p data-empty="no-match" className="py-2 text-sm text-muted-foreground">
          {a.noMatch(query.trim())}
        </p>
      ) : (
        <FieldGroup
          role="group"
          aria-label={a.tabs.config}
          className="max-h-80 gap-2 overflow-y-auto"
        >
          {rows.map((row) => (
            <HostRowItem
              key={row.machine.id}
              row={row}
              on={picked.has(row.machine.id)}
              onPick={onPick}
            />
          ))}
        </FieldGroup>
      )}
      <FieldError>{pickError}</FieldError>
    </div>
  );
}

/**
 * The body: a tab per way in (kit `Tabs`, the line look) and the active tab's panel.
 */
export function AddMachineBody(props: AddMachineBodyProps) {
  const a = S.machines.addDialog;
  const { tab, onTab, form, errors, onField, onSignIn } = props;
  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={(next) => onTab(next as AddTab)}>
        <TabsList variant="line">
          {ADD_TABS.map((key) => (
            <TabsTrigger key={key} value={key}>
              {a.tabs[key]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} data-tab={tab} className="pt-4">
          {tab === "config" ? (
            <ConfigPanel {...props} />
          ) : (
            <HostFields form={form} errors={errors} onChange={onField} onSignIn={onSignIn} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export interface AddMachineFooterProps {
  /** Why the last Add did not go through, when the server said so; null otherwise. */
  error: ReactNode;
  installNow: boolean;
  onInstallNow: (on: boolean) => void;
  /** Add's word: how many the first tab has ticked, when more than one. */
  submitLabel: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}

/**
 * The footer: the box at the start of the row, Cancel and Add at its end, and over them, when the
 * last Add did not go through, why. On a phone the footer
 * stacks in reverse (Add on top); the box is ordered last so it still sits above the buttons it
 * changes, and comes before them in tab order.
 */
export function AddMachineFooter({
  error,
  installNow,
  onInstallNow,
  submitLabel,
  busy,
  onCancel,
  onSubmit,
}: AddMachineFooterProps) {
  return (
    <>
      {/* Over the button that asked, in sight wherever the fields are scrolled to. */}
      {error !== null && (
        <Alert variant="warning">
          <CircleAlertIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter className="sm:items-center">
        <Field
          orientation="horizontal"
          className="w-auto max-sm:order-last sm:mr-auto in-data-stacked:order-last"
        >
          <Checkbox
            id="add-machine-install-now"
            data-option="install-now"
            checked={installNow}
            onCheckedChange={(on) => onInstallNow(on)}
          />
          <FieldLabel htmlFor="add-machine-install-now" className="font-normal">
            {S.machines.addDialog.installNow}
          </FieldLabel>
        </Field>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          {S.common.cancel}
        </Button>
        {/* Always pressable: pressing it says what is missing (the kit's Forms pattern). */}
        <Button disabled={busy} aria-busy={busy} data-action="add" onClick={onSubmit}>
          {busy ? <Spinner /> : <PlusIcon />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </>
  );
}

/** What the dialog would add: the hosts ticked, the host typed in by hand, and the box. */
interface AddDraft {
  picked: readonly string[];
  host: HostForm;
  installNow: boolean;
}

const NEW_DRAFT: AddDraft = { picked: [], host: NEW_HOST_FORM, installNow: true };

/** The draft as Add would send it: the ticks in any order, the host trimmed. */
const normalizeDraft = (draft: AddDraft) => ({
  picked: [...draft.picked].sort(),
  host: normalizeHostForm(draft.host),
  installNow: draft.installNow,
});

/** What the page hears once machines are on it: the list as the server answered, and how they came. */
export interface AddedMachines {
  state: MachinesUseResponse;
  verb: "use" | "add";
  count: number;
}

export function AddMachineDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  state,
  onClose,
  onAdded,
}: {
  projectId: string;
  /** The machines list the page holds: which hosts are on it already. */
  state: MachinesResponse;
  onClose: () => void;
  onAdded: (added: AddedMachines) => void;
} & DialogPresenceProps) {
  const a = S.machines.addDialog;
  const [tab, setTab] = useState<AddTab>(ADD_TABS[0]);
  const [hosts, setHosts] = useState<SshHostSummary[]>([]);
  const [query, setQuery] = useState("");
  const draft = useFormDraft<AddDraft>(NEW_DRAFT, { normalize: normalizeDraft });
  const { host: form, installNow } = draft.draft;
  const picked: ReadonlySet<string> = new Set(draft.draft.picked);
  /** What the server refused, under its field (the name, the password); cleared on the next edit. */
  const [refused, setRefused] = useState<{ field: HostField; text: string } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  // The host this dialog wrote into the ssh config, when what followed failed: a second Add
  // rewrites that block with the form as it now stands instead of refusing the name it wrote.
  const [written, setWritten] = useState<string | null>(null);

  // The lines beside each name come from the config once, when the dialog opens; the rows
  // themselves are the page's list, so a host without them still shows by its name.
  useEffect(() => {
    let cancelled = false;
    api.getSshHosts(projectId).then(
      (answer) => {
        if (!cancelled) setHosts(answer.hosts);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const rows = hostRows(state, hosts, query);
  const offered = hostRows(state, hosts, "").length;
  const requestClose = useGuardedClose(onClose, draft.scope, { locked: busy });

  const name = form.alias.trim();
  const found = validateHostForm(form);
  if (
    found.alias === undefined &&
    name !== written &&
    state.machines.some((machine) => machine.alias === name)
  ) {
    found.alias = S.machines.host.exists;
  }
  // Checked on Add (the kit's Forms pattern); after the first press, as fields change.
  const [submitted, setSubmitted] = useState(false);
  const errors = shownErrors(found, submitted && tab === "manual");
  if (refused !== undefined) errors[refused.field] = refused.text;
  const pickError = submitted && tab === "config" && picked.size === 0 ? a.pickNone : undefined;

  const pick = (id: string) =>
    draft.setDraft((prev) => ({
      ...prev,
      picked: prev.picked.includes(id)
        ? prev.picked.filter((one) => one !== id)
        : [...prev.picked, id],
    }));
  const field = (key: HostField, value: string) => {
    draft.setDraft((prev) => ({ ...prev, host: { ...prev.host, [key]: value } }));
    setRefused(undefined);
  };
  const signIn = (next: SignIn) => {
    draft.setDraft((prev) => ({ ...prev, host: { ...prev.host, signIn: next } }));
    setRefused(undefined);
  };

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    if (tab === "manual" && hasErrors(found)) return focusFirstInvalid();
    if (tab === "config" && picked.size === 0) {
      // Nothing offered: the way in is the other tab, whose button the panel shows.
      if (offered === 0) {
        inOpenDialog('[data-action="to-manual"]')?.focus();
      }
      return;
    }
    setError(null);
    const plan = addPlan(tab, [...picked], form.alias, installNow);
    setBusy(true);
    try {
      if (plan.writeHost && name === written) {
        const { alias, ...block } = hostRequest(form);
        await api.updateSshHost(projectId, alias, block);
      } else if (plan.writeHost) {
        await api.addSshHost(projectId, hostRequest(form));
        setWritten(name);
      }
      const answer =
        plan.verb === "use"
          ? await api.useMachines(projectId, plan.machines)
          : await api.addMachines(projectId, plan.machines);
      onAdded({ state: answer, verb: plan.verb, count: plan.machines.length });
      onClose();
    } catch (err) {
      // A name the config already has belongs under its field, and so does a password the
      // server cannot use; anything else under the form.
      if (err instanceof ApiError && err.code === "ssh_host_exists") {
        setRefused({ field: "alias", text: S.machines.host.exists });
      } else if (
        err instanceof ApiError &&
        (err.code === "ssh_password_invalid" || err.code === "ssh_password_unsupported")
      ) {
        setRefused({ field: "password", text: hostErrorText(err) });
      } else {
        setError(failureNode(err, { mask: { hosts: true } }));
      }
    } finally {
      setBusy(false);
    }
  };

  const count = tab === "config" ? picked.size : 1;
  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      {/* Anchored at the top: the hand-filled tab is twice as tall as the list, and switching
          must not move the tab strip under the pointer. The body scrolls between the header
          and the footer when the window is short. */}
      <DialogContent className="sm:max-w-lg" placement="top">
        <DialogHeader>
          <DialogTitle>{a.title}</DialogTitle>
          <DialogDescription>{a.intro}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <AddMachineBody
            tab={tab}
            onTab={(next) => {
              setTab(next);
              setSubmitted(false);
              setError(null);
            }}
            rows={rows}
            offered={offered}
            query={query}
            onQuery={setQuery}
            picked={picked}
            onPick={pick}
            form={form}
            errors={errors}
            pickError={pickError}
            onField={field}
            onSignIn={signIn}
          />
        </DialogBody>
        <AddMachineFooter
          error={error}
          installNow={installNow}
          onInstallNow={(on) => draft.patch({ installNow: on })}
          submitLabel={count > 1 ? a.submitCount(count) : a.submit}
          busy={busy}
          onCancel={requestClose}
          onSubmit={() => void submit()}
        />
      </DialogContent>
    </Dialog>
  );
}
