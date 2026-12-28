/**
 * The Agents page's "Create Agent" dialog (agents-page.tsx): name and description, and what the
 * new Agent starts with — plugins from the library (each one's skills, hook package and MCP
 * servers), and Skills from a project directory's .agents/skills or .claude/skills — through
 * form-variant dropdowns over the shared multi-select panel, with select all / select none. A
 * plain new Agent otherwise starts with none; one from an exported file is the page's "Import
 * agent", which the line under the title points to.
 * A picked plugin with a stdio MCP server asks before the Agent is created, showing the command
 * it runs on this server.
 *
 * A record dialog under the settings commit model: the dialog is one form. Create is always
 * pressable (the kit's Forms pattern): pressing it without a name says so under the name and puts
 * the caret there. The id is made from the name; it stands folded away at the end for who wants a
 * certain one, and a typed one is checked against the naming rule. The description and the
 * directory's Skills are marked optional. Closing it with anything filled in (Cancel, Esc, the ×, a press
 * outside) asks before it is thrown away. The form is mounted
 * only while the dialog is open, so every opening starts empty — the spec's 「创建弹窗不留草稿」.
 * A refusal of the id lands under the id, unfolded, any other at the end of the form, and the dialog
 * stays open as it was.
 *
 * Where a machine is connected, the first field is where the Agent is created: this server, or
 * that machine — where it then lives (lib/agent-location.ts). On a machine the whole create runs
 * there: the plugins on offer are that machine's library, the Skills directory is browsed on it,
 * and it decides whether the id is free. A new location drops the plugins
 * and the directory picked for the old one, which would name things the new one may not have.
 *
 * The plugins start ticked with the library's default-install ones (`PluginItem.defaultInstall`), which the user may untick. Until the plugin field is touched it
 * follows the location's library as it arrives; Create then sends the list on screen together with
 * `defaultPlugins: false`, so the server installs exactly what was shown. With no library to show
 * and nothing picked, it sends neither, and the server adds its defaults.
 *
 * A caller may open the form prefilled (`initial`): the plugin market's 「新建空白 Agent」 starts
 * it with the plugin's title as the name and the plugin ticked beside the defaults. The prefill is the form's baseline,
 * not something the user typed, so closing it untouched asks nothing.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type {
  AgentCreateRequest,
  PluginItem,
  SkillMetadataItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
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
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
  toast,
  discardUnsaved,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { SquareTerminalIcon } from "lucide-react";
import { ConfirmDialog, PickerField } from "./kit-parts";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  SEMANTIC_ID_PATTERN,
  failureNode,
  focusFirstInvalid,
  useProject,
} from "@prismshadow/penguin-web/internal";
import {
  SkillPickList,
  addSkillNames,
  removeSkillNames,
  toggleSkillName,
  type PickableItem,
} from "../skills";
import {
  SemanticIdDetails,
  sayNotCreated,
  useCreateRun,
  useSemanticId,
  WorkspaceSelect,
  StdioDisclosure,
  stdioServers,
} from "@prismshadow/penguin-web/internal-hub";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
/** A library plugin as a picker row, keeping what the create confirmation reads: its title and its MCP servers. */
export type PluginPickItem = PickableItem &
  Pick<PluginItem, "title" | "titleZh" | "mcpServers" | "defaultInstall">;

/** The location picker's value for this server: a machine id is never empty. */
const HERE = "";

/** A connected machine the Agent can be created on: its id, and its SSH alias to show. */
export interface LocationChoice {
  value: string;
  label: string;
}

/** The dialog's form: what Create sends, as typed and picked. */
export interface CreateAgentDraft {
  /** The machine the Agent is created on; null for this server. */
  location: string | null;
  name: string;
  agentId: string;
  description: string;
  /**
   * Library plugins to install into the new Agent, in pick order; null until the field is
   * touched, which means the location's default-install plugins (defaultPicks).
   */
  plugins: string[] | null;
  /**
   * The project directory Skills are imported from, kept apart from the library picks: the
   * server lets a directory Skill and a library plugin's Skill share a name (the directory one
   * wins), which one flat list of picked names could not express.
   */
  skillsDir: string;
  /** The Skills picked from that directory. */
  dirSkills: string[];
}

const EMPTY: CreateAgentDraft = {
  location: null,
  name: "",
  agentId: "",
  description: "",
  plugins: null,
  skillsDir: "",
  dirSkills: [],
};

/** The library's default-install plugins, in library order: what the field starts ticked with. */
export function defaultPicks(library: readonly PluginPickItem[] | null): string[] {
  return (library ?? []).filter((plugin) => plugin.defaultInstall === true).map((p) => p.name);
}

/**
 * What Create would send, for the dirty comparison: the text trimmed, and the plugins as a set
 * with an untouched field read as the defaults — so ticking a default off and on again is clean.
 */
const normalizeCreate = (defaults: readonly string[]) => (draft: CreateAgentDraft) => ({
  ...draft,
  name: draft.name.trim(),
  agentId: draft.agentId.trim(),
  description: draft.description.trim(),
  plugins: [...(draft.plugins ?? defaults)].sort(),
});

export interface CreateAgentDialogProps {
  open: boolean;
  /** Its close has played out (a host that keeps it mounted until then). */
  onOpenChangeComplete?: (open: boolean) => void;
  projectId: string | null;
  /** This server's plugin library as picker rows; null until the page's fetch succeeds. */
  library: PluginPickItem[] | null;
  /** Why the library could not be read, in place of the field's hint. */
  libraryError: ReactNode;
  /** The connected machines an Agent can be created on; empty (the field hidden) when none is. */
  machines?: readonly LocationChoice[];
  /** What the form opens with in place of an empty one, and is compared against (see the header). */
  initial?: Partial<CreateAgentDraft>;
  onClose: () => void;
  /** The footer's way to "Import agent": the page closes this dialog and opens that one. */
  onImport?: () => void;
  /**
   * The Agent was created on `machineId` (null: this server), `agent` as the server answered it.
   * The Agents page closes the dialog and goes to it; the plugin market closes it and keeps its
   * manage-installs list open.
   */
  onCreated: (
    agentId: string,
    machineId: string | null,
    agent: AgentSummary,
    /** The person closed the dialog before the answer came, so nobody goes to the Agent. */
    away: boolean,
  ) => Promise<void>;
}

export function CreateAgentDialog(props: CreateAgentDialogProps) {
  // Mounted from the open until its close has played out (the kit's modal enter and exit).
  return (
    <DialogPresence when={props.open ? props : null}>
      {(held, presence) => (
        <CreateAgentForm
          {...held}
          open={presence.open}
          onOpenChangeComplete={(open) => {
            presence.onOpenChangeComplete(open);
            props.onOpenChangeComplete?.(open);
          }}
        />
      )}
    </DialogPresence>
  );
}

function CreateAgentForm({
  open,
  onOpenChangeComplete,
  projectId,
  library: libraryHere,
  libraryError: libraryErrorHere,
  machines = [],
  initial,
  onClose,
  onImport,
  onCreated,
}: CreateAgentDialogProps) {
  const [defaults, setDefaults] = useState<string[]>(() => defaultPicks(libraryHere));
  /**
   * Where the dialog puts focus on opening, given to the kit's dialog rather than as `autoFocus`.
   * `autoFocus` lands before the dialog notes where focus was, so it would note this field, and
   * closing would hand focus to an older control (one under another dialog, even) instead of to
   * the control that opened it.
   */
  const nameRef = useRef<HTMLInputElement>(null);
  const form = useFormDraft(initial === undefined ? EMPTY : { ...EMPTY, ...initial }, {
    normalize: normalizeCreate(defaults),
  });
  const {
    location,
    name,
    agentId,
    description,
    plugins: pickedPlugins,
    skillsDir,
    dirSkills: pickedDirSkills,
  } = form.draft;
  /** A machine's own library, read when it is picked: the plugins it would install from. */
  const [machineLibrary, setMachineLibrary] = useState<{
    machineId: string;
    items: PluginPickItem[] | null;
    error: ReactNode;
  } | null>(null);
  useEffect(() => {
    if (location === null) return;
    let cancelled = false;
    setMachineLibrary({ machineId: location, items: null, error: null });
    api.getPluginLibrary(location).then(
      (res) => {
        if (cancelled) return;
        const items = res.groups.flatMap((g) => g.plugins);
        setMachineLibrary({ machineId: location, items, error: null });
      },
      (e: unknown) => {
        if (cancelled) return;
        setMachineLibrary({
          machineId: location,
          items: null,
          error: failureNode(e, { what: "a machine's plugin library could not be read" }),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [location]);
  const onMachine =
    location === null ? null : machineLibrary?.machineId === location ? machineLibrary : null;
  /** The library the picked location installs from, and why it could not be read. */
  const library = location === null ? libraryHere : (onMachine?.items ?? null);
  const libraryError = location === null ? libraryErrorHere : (onMachine?.error ?? null);
  // The defaults follow the location's library as it arrives, kept in state so the dirty
  // comparison reads the same list the field shows.
  const libraryDefaults = defaultPicks(library);
  if (libraryDefaults.join("\0") !== defaults.join("\0")) setDefaults(libraryDefaults);
  /** The plugins on screen: the picks, or the defaults while the field is untouched. */
  const plugins = pickedPlugins ?? libraryDefaults;
  /** The picked machine's name, for the words that say where a command runs. */
  const machineLabel =
    location === null ? undefined : machines.find((m) => m.value === location)?.label;
  /** What the server refused about the id, under it. Cleared by the next edit of the id. */
  const [refused, setRefused] = useState<ReactNode>(undefined);
  /** Any other failure of the create. */
  const [failed, setFailed] = useState<ReactNode>(undefined);
  const run = useCreateRun(() => discardUnsaved(form.scope));
  const { busy } = run;
  const askClose = useGuardedClose(onClose, form.scope);
  const requestClose = () => run.leave(askClose, onClose);
  /** Over to the import dialog: what was filled in here goes nowhere with it, so it asks first. */
  const askImport = useGuardedClose(onImport ?? onClose, form.scope);
  const requestImport = () => run.leave(askImport, onImport ?? onClose);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  /** The Skills the picked directory carries (null while none is picked or it is being read). */
  const [dirSkills, setDirSkills] = useState<SkillMetadataItem[] | null>(null);
  const [dirSkillsError, setDirSkillsError] = useState<ReactNode>(null);
  const [dirSkillsOpen, setDirSkillsOpen] = useState(false);
  /** Creating waits on the confirmation a picked plugin's stdio MCP server asks for: the command it runs on this server. */
  const [stdioConfirmOpen, setStdioConfirmOpen] = useState(false);
  const fieldId = useId();
  const locations = [{ value: HERE, label: S.agent.createLocationHere }, ...machines];

  const id = agentId.trim();
  const { agents } = useProject();
  // On a machine its own Agents decide what is taken; the server there says so.
  const ids = useSemanticId({
    typed: agentId,
    name,
    kind: "agent",
    taken: location === null ? agents.map((a) => a.agentId) : [],
  });
  // The id is made from the name; a typed one is checked.
  const idBroken = id !== "" && !SEMANTIC_ID_PATTERN.test(id);
  const nameMissing = name.trim() === "" && id === "";
  // Checked on Create (the kit's Forms pattern); after the first press, as the id changes.
  const [submitted, setSubmitted] = useState(false);
  const idError = refused ?? (submitted && idBroken ? S.agent.idHint : undefined);
  const nameError = submitted && nameMissing ? S.agent.nameRequired : undefined;

  // Re-read whenever the picked directory changes. A directory that carries no Skills answers with
  // an empty list, which the field states in place of its hint rather than treating as a failure.
  useEffect(() => {
    if (!skillsDir || !projectId) {
      setDirSkills(null);
      setDirSkillsError(null);
      return;
    }
    let cancelled = false;
    // The previous directory's Skills go first: keeping them would leave their rows on offer and
    // their picked names submittable against the newly picked directory.
    setDirSkills(null);
    setDirSkillsError(null);
    api
      .listDirectorySkills(projectId, skillsDir, location)
      .then((res) => {
        if (!cancelled) setDirSkills(res.skills);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setDirSkills(null);
        setDirSkillsError(failureNode(e, { what: "a directory's Skills could not be listed" }));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, skillsDir, location]);

  // Picked names are dropped when they are no longer on offer, so switching directories cannot
  // submit a name the new one does not carry.
  const { setDraft } = form;
  useEffect(() => {
    setDraft((d) => {
      if (d.dirSkills.length === 0) return d;
      if (dirSkills === null) return { ...d, dirSkills: [] };
      const available = new Set(dirSkills.map((skill) => skill.name));
      const next = d.dirSkills.filter((n) => available.has(n));
      return next.length === d.dirSkills.length ? d : { ...d, dirSkills: next };
    });
  }, [dirSkills, setDraft]);

  /** The picked seed plugins that carry a stdio MCP server: creating the Agent runs their commands on this server. */
  const stdioSeeds = (library ?? []).filter(
    (plugin) => plugins.includes(plugin.name) && stdioServers(plugin).length > 0,
  );

  /** `confirmed`: the stdio confirmation was answered, or nothing picked asks for one. */
  const create = async (confirmed = false) => {
    if (!projectId || busy) return;
    setSubmitted(true);
    if (nameMissing || idBroken) {
      // The field marks itself invalid on this render; put the caret in it.
      focusFirstInvalid();
      return;
    }
    // A seed plugin with a stdio server runs a command on this server whenever a session of the
    // new Agent starts — said, and confirmed, before anything is created, as installing it later
    // from the Plugins page would ask.
    if (!confirmed && stdioSeeds.length > 0) {
      setStdioConfirmOpen(true);
      return;
    }
    const current = run.start();
    setRefused(undefined);
    setFailed(undefined);
    try {
      // Without a name the server takes the id for it. A person fills this dialog, so the new
      // Agent's author is `user`.
      const body: Omit<AgentCreateRequest, "agentId"> = { author: "user" };
      if (name.trim()) body.name = name.trim();
      if (description.trim()) body.description = description.trim();
      // Picked plugins are seeded server-side inside the same create call, so a failure leaves
      // no half-equipped Agent behind. The list on screen is the whole list, defaults included;
      // only when there was none to show does the server pick its defaults.
      if (plugins.length > 0) body.plugins = plugins;
      if (pickedPlugins !== null || library !== null) body.defaultPlugins = false;
      // The pair only means anything together, so it is sent only when a directory actually
      // contributed something — picking a directory and then no Skills from it is a plain Agent.
      if (skillsDir && pickedDirSkills.length > 0) {
        body.skillsDirectory = skillsDir;
        body.directorySkills = pickedDirSkills;
      }
      const res = await ids.create(
        (made) => api.createAgent(projectId, { agentId: made, ...body }, location),
        current,
      );
      // Created: nothing typed is unsaved any more. Forgotten now rather than when the dialog
      // unmounts, since the page navigates to the new Agent right after and the leave guard
      // would otherwise ask about a form that was just saved.
      if (!current.left) discardUnsaved(form.scope);
      else toast.success(S.semanticId.createdAnyway(name.trim() || res.agent.agentId));
      await onCreated(res.agent.agentId, location, res.agent, current.left);
    } catch (e) {
      if (current.left) {
        sayNotCreated(name.trim() || ids.value, e, "an Agent could not be created");
        return;
      }
      (ids.refusesTyped(e) ? setRefused : setFailed)(
        failureNode(e, { what: "an Agent could not be created" }),
      );
    } finally {
      run.end(current);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChangeComplete={onOpenChangeComplete}
        onOpenChange={(open) => {
          if (!open) run.leave(askClose, onClose);
        }}
      >
        <DialogContent className="sm:max-w-lg" initialFocus={nameRef}>
          <DialogHeader>
            <DialogTitle>{S.agent.createTitle}</DialogTitle>
            {/* An Agent from an exported file is the page's import: said under the title, so the
                footer holds only Cancel and Create on one row. */}
            {onImport !== undefined && (
              <DialogDescription className="flex flex-wrap items-center gap-x-2">
                <span>{S.agent.createFromFileHint}</span>
                <Button variant="link" onClick={requestImport}>
                  {S.agent.importAgent}
                </Button>
              </DialogDescription>
            )}
          </DialogHeader>
          {/* The fields scroll between the fixed header and footer, so Create stays on screen when
              an error or a picked directory makes the form taller than the window. */}
          <DialogBody>
            <FieldGroup className="gap-4">
              {/* Where the Agent is created, first: everything below is read from that server. Only
                  once there is a machine to pick. */}
              {machines.length > 0 && (
                <Field>
                  <FieldLabel htmlFor={`${fieldId}-location`} info={S.agent.createLocationInfo}>
                    {S.agent.createLocation}
                  </FieldLabel>
                  <Select
                    items={locations}
                    value={location ?? HERE}
                    disabled={busy}
                    onValueChange={(next) => {
                      if (next === null || next === (location ?? HERE)) return;
                      form.patch({
                        location: next === HERE ? null : next,
                        plugins: null,
                        skillsDir: "",
                        dirSkills: [],
                      });
                    }}
                  >
                    <SelectTrigger
                      id={`${fieldId}-location`}
                      aria-label={S.agent.createLocation}
                      className="w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {locations.map((choice) => (
                        <SelectItem key={choice.value} value={choice.value}>
                          {choice.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              {/* The name is all it takes: the id is made from it, and stands folded away at the end. */}
              <Field data-invalid={nameError !== undefined || undefined}>
                <FieldLabel htmlFor={`${fieldId}-name`}>{S.common.name}</FieldLabel>
                <Input
                  id={`${fieldId}-name`}
                  value={name}
                  aria-invalid={nameError !== undefined || undefined}
                  {...(nameError !== undefined
                    ? { "aria-describedby": `${fieldId}-name-error` }
                    : {})}
                  onChange={(e) => form.patch({ name: e.target.value })}
                  ref={nameRef}
                />
                <FieldError id={`${fieldId}-name-error`}>{nameError}</FieldError>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${fieldId}-description`} optional>
                  {S.agent.description}
                </FieldLabel>
                <Textarea
                  id={`${fieldId}-description`}
                  rows={3}
                  value={description}
                  onChange={(e) => form.patch({ description: e.target.value })}
                />
              </Field>
              {/* Seed plugins: a picker field over the shared multi-select list, so a dialog field
                  and the composer's dropdown offer one list with one set of row semantics. */}
              <Field data-invalid={libraryError ? true : undefined}>
                <FieldLabel htmlFor={`${fieldId}-plugins`} optional>
                  {S.agent.createPlugins}
                </FieldLabel>
                <PickerField
                  id={`${fieldId}-plugins`}
                  open={pluginsOpen}
                  onOpenChange={setPluginsOpen}
                  label={
                    plugins.length === 0
                      ? S.agent.createPluginsPlaceholder
                      : S.agent.createPluginsPicked(plugins.length)
                  }
                  muted={plugins.length === 0}
                  ariaLabel={S.agent.createPlugins}
                  disabled={busy}
                >
                  <SkillPickList
                    skills={library ?? []}
                    selected={plugins}
                    onToggle={(pluginName) =>
                      setDraft((d) => ({
                        ...d,
                        plugins: toggleSkillName(d.plugins ?? libraryDefaults, pluginName),
                      }))
                    }
                    onSelectAll={(names) =>
                      setDraft((d) => ({
                        ...d,
                        plugins: addSkillNames(d.plugins ?? libraryDefaults, names),
                      }))
                    }
                    onSelectNone={(names) =>
                      setDraft((d) => ({
                        ...d,
                        plugins: removeSkillNames(d.plugins ?? libraryDefaults, names),
                      }))
                    }
                    emptyHint={library === null ? S.common.loading : S.agent.createPluginsEmpty}
                    searchPlaceholder={S.plugins.searchPlaceholder}
                    noMatchHint={S.chat.pluginsNoMatch}
                  />
                </PickerField>
                {libraryError ? (
                  <FieldError>{libraryError}</FieldError>
                ) : (
                  <FieldDescription>{S.agent.createPluginsHint}</FieldDescription>
                )}
              </Field>
              {/* Skills a checkout already carries: pick the project directory, then pick from what
                  its .agents/skills / .claude/skills hold. Separate from the library field because a
                  directory Skill may share a library plugin's Skill name and still be the one
                  installed. */}
              <Field data-invalid={dirSkillsError ? true : undefined}>
                <FieldLabel optional>{S.agent.createDirSkills}</FieldLabel>
                <WorkspaceSelect
                  // Keyed by the location: a picker browsing one server is not reused for another.
                  key={location ?? HERE}
                  projectId={projectId ?? ""}
                  workspace={skillsDir}
                  onChange={(next) => form.patch({ skillsDir: next })}
                  machineId={location}
                  chooseMachine={false}
                  variant="form"
                  fieldLabel={S.agent.createDirSkills}
                  emptyLabel={S.agent.createDirSkillsPick}
                  clearLabel={S.agent.createDirSkillsClear}
                />
                {skillsDir && dirSkills !== null && dirSkills.length > 0 && (
                  <PickerField
                    open={dirSkillsOpen}
                    onOpenChange={setDirSkillsOpen}
                    label={
                      pickedDirSkills.length === 0
                        ? S.agent.createSkillsPlaceholder
                        : S.agent.createSkillsPicked(pickedDirSkills.length)
                    }
                    muted={pickedDirSkills.length === 0}
                    ariaLabel={S.agent.createDirSkills}
                    disabled={busy}
                  >
                    <SkillPickList
                      skills={dirSkills}
                      selected={pickedDirSkills}
                      onToggle={(skillName) =>
                        setDraft((d) => ({
                          ...d,
                          dirSkills: toggleSkillName(d.dirSkills, skillName),
                        }))
                      }
                      onSelectAll={(names) =>
                        setDraft((d) => ({ ...d, dirSkills: addSkillNames(d.dirSkills, names) }))
                      }
                      onSelectNone={(names) =>
                        setDraft((d) => ({
                          ...d,
                          dirSkills: removeSkillNames(d.dirSkills, names),
                        }))
                      }
                      emptyHint={S.agent.createDirSkillsEmpty}
                    />
                  </PickerField>
                )}
                {dirSkillsError ? (
                  <FieldError>{dirSkillsError}</FieldError>
                ) : (
                  <FieldDescription>
                    {!skillsDir
                      ? S.agent.createDirSkillsHint
                      : dirSkills === null
                        ? S.common.loading
                        : dirSkills.length === 0
                          ? S.agent.createDirSkillsEmpty
                          : S.agent.createDirSkillsFound(dirSkills.length)}
                  </FieldDescription>
                )}
              </Field>
              <SemanticIdDetails
                projectId={projectId}
                kind="agent"
                label={S.agent.id}
                hint={S.agent.idHint}
                value={agentId}
                made={ids.value}
                source={name.trim() || description}
                error={idError}
                disabled={busy}
                onChange={(next) => {
                  form.patch({ agentId: next });
                  setRefused(undefined);
                }}
              />
            </FieldGroup>
          </DialogBody>
          {/* Over the button that asked, in sight wherever the fields are scrolled to. */}
          <FieldError>{failed}</FieldError>
          <DialogFooter>
            <Button variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button disabled={busy} onClick={() => void create()}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* A picked plugin with a stdio MCP server: the command it runs on this server, before the
          Agent exists. */}
      <ConfirmDialog
        open={stdioConfirmOpen}
        title={S.agent.createStdioQuestion(name.trim() || ids.value)}
        tone="primary"
        icon={SquareTerminalIcon}
        confirmLabel={S.common.create}
        onClose={() => setStdioConfirmOpen(false)}
        onConfirm={() => {
          setStdioConfirmOpen(false);
          void create(true);
        }}
      >
        <StdioDisclosure plugins={stdioSeeds} machine={machineLabel} />
      </ConfirmDialog>
    </>
  );
}
