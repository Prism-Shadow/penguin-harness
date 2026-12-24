/**
 * Agent settings page: nine tabs —
 * Overview (avatar field, name/description form + two ruled sections in the skills import modal's
 * family: Agent State — State version, export / replace from file and the copyable State
 * path — and Kernel — the defaults generation with its update / restore-defaults
 * actions), System Prompt (AGENTS.md and system_prompt editors + placeholder
 * reference), Runtime (max_turns, model.*, compaction.*), Tools (editable built-in
 * tools table + the MCP Server form, mcp-servers-section.tsx), Plugins (plugins-tab.tsx: four
 * sub-pages — the Agent's plugins, its Skills, its hook packages and its workbenches),
 * Memory (memory-tab.tsx), Vault (vault-tab.tsx), Schedule (schedules-tab.tsx), API (api-tab.tsx:
 * the Agent's public API, kept by this server). The system Agent's page has only a read-only
 * Overview and the Plugins tab's system apps (system-agent-settings.tsx).
 * Save = PUT config (sends only the changed keys; YAML comments are preserved
 * server-side).
 *
 * Every form tab follows the settings commit model: its typed fields are a draft
 * (`useFormDraft`) that only Save writes, Save is live while the draft changed and checks it
 * when pressed (the kit's Forms pattern: each error under its field, the caret on the first),
 * and Reset puts the stored values back. The open tab lives in `?tab=` alone, so a tab
 * switch, Back, a sidebar link and the browser's back button are all navigations that the
 * app's leave guard holds while a tab has unsaved edits. Switches write at once, alone — the
 * tools table's `call_description` included. A replace from file asks before it replaces the
 * Agent State.
 *
 * A machine's Agent has the same page at `?machine=<id>` (lib/agent-location.ts): every read and
 * write goes to that machine, which the page hands every tab through `AgentLocationContext`.
 * While the machine cannot be asked, the page says why instead of showing anything stale.
 *
 * The header leads with the Agent's avatar — its own picture, or the default — and only shows it:
 * the Overview tab's first field changes it (agent-avatar-field.tsx), saved on its own the moment
 * a crop is confirmed rather than with the tab's Save.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useNavigate, useParams, useSearchParams } from "react-router";
import type {
  AgentConfigDto,
  AgentConfigResponse,
  AgentConfigUpdateRequest,
  AgentKernelUpdateResponse,
} from "@prismshadow/penguin-library-agent/types";
import type { AgentAuthor } from "@prismshadow/penguin-library-plugin/types";
import type { ToolPermission } from "@prismshadow/penguin-core/interfaces";
import {
  AgentAvatar,
  Badge,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  PageHeader,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMedia,
  PageHeaderTitle,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  MetaLine,
  MetaLineItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  InfoPopover,
  useFormDraft,
  type FormDraft,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon, BotOffIcon, Trash2Icon } from "lucide-react";
import { toastSuccess } from "@prismshadow/penguin-ui";

import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  useDocumentTitle,
  scopeKey,
  scoped,
  scopedValue,
  type Scoped,
  useLeaveOnProjectSwitch,
  NoProjectState,
  useProject,
  useMachines,
  AgentLocationContext,
  machineInSearch,
  useAgentLocation,
  machineLink,
  remoteAgentsEmpty,
  publishMachineAgentsChanged,
  readMachineAgents,
  useAgentAvatarSrc,
  toastApiError,
  failureNode,
  ThinkingLevelSelect,
  effectiveThinkingLevel,
} from "@prismshadow/penguin-web/internal";
import { AGENT_AVATAR_PREVIEW_SIZE, AgentAvatarField } from "./agent-avatar-field";
import { ConfirmDialog, IconAction, Loading, PageColumn, Tip } from "./kit-parts";
import {
  HANDOFF_NOTE_PLACEHOLDERS,
  REMINDER_PLACEHOLDERS,
  normalizeRuntime,
  runtimeDraftOf,
  runtimeErrors,
  runtimeUpdateOf,
} from "./runtime-form";
import type { RuntimeDraft, RuntimeNumberField } from "./runtime-form";
import {
  hasDescriptionProperty,
  normalizeTools,
  toolsDraftOf,
  toolsErrors,
  toolsUpdateOf,
  TOOL_NUMBER_DEFAULTS,
  withCallDescription,
  type ToolNumberField,
  type ToolRowDraft,
} from "./tools-form";

import { PluginsTab } from "./plugins-tab";
import {
  AgentStateSection,
  CARD_ACTION_UNDER_TITLE,
  CARD_HEADER_STACKED,
} from "./agent-overview-fields";
import { SystemAgentOverview } from "./system-agent-settings";
import {
  PLUGIN_PARAM,
  SUBPAGE_TABS,
  resolvePluginsSubPage,
  type PluginsSubPage,
} from "./plugins-subpages";
import { MemoryTab } from "./memory-tab";
import { kernelTabLabel } from "./kernel-labels";
import { AGENT_AUTHORS } from "./agent-groups";
import { VaultTab } from "./vault-tab";
import { SchedulesTab } from "./schedules-tab";
import { ApiTab } from "./api-tab";
import { McpServersSection } from "./mcp-servers-section";
import { AgentExportDialog } from "./agent-export-dialog";
import { AgentImportDialog } from "./agent-import-dialog";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";
type TabKey =
  | "overview"
  | "prompt"
  | "runtime"
  | "tools"
  | "plugins"
  | "memory"
  | "vault"
  | "schedules"
  | "api";

/**
 * Narrow an untrusted `?tab=` query value to a known tab key (exported for unit tests):
 * validated against the live TABS keys — not a hardcoded list — so newly added tabs
 * deep-link without touching this helper; missing/unknown values fall back to the default.
 * An alias names the tab another value opens (a sub-page's own value opens its tab).
 */
export function resolveTabKey<K extends string>(
  raw: string | null,
  tabs: ReadonlyArray<{ key: K }>,
  fallback: K,
  aliases: Readonly<Record<string, K>> = {},
): K {
  const key = raw !== null && Object.hasOwn(aliases, raw) ? aliases[raw] : raw;
  return tabs.some((t) => t.key === key) ? (key as K) : fallback;
}

export function AgentSettingsPage() {
  // Read inside the component: after a language switch remount, this picks up the current dictionary.
  const TABS = [
    { key: "overview", label: S.agent.tabOverview },
    { key: "prompt", label: S.agent.tabPrompt },
    { key: "runtime", label: S.agent.tabRuntime },
    { key: "tools", label: S.agent.tabTools },
    { key: "plugins", label: S.agent.tabPlugins },
    { key: "memory", label: S.agent.tabMemory },
    { key: "vault", label: S.agent.tabVault },
    { key: "schedules", label: S.agent.tabSchedules },
    { key: "api", label: S.agent.tabApi },
  ] as const;
  const navigate = useNavigate();
  const params = useParams<{ agentId: string }>();
  const agentId = params.agentId ?? "";
  useDocumentTitle(S.agent.settings);
  const { currentProject, noProjects, agents, reloadAgents: reloadHere } = useProject();
  const projectId = currentProject?.projectId ?? null;
  // The route's Agent is one of the Project the page was opened in: a Project switch leaves for
  // the new Project's Agents, where every tab would otherwise answer "This agent no longer exists."
  const switchedAway = useLeaveOnProjectSwitch(projectId, "/agents");

  // The open tab is the `?tab=` value alone (the Agents page's stat icons deep-link with it;
  // missing or unknown values fall back to "overview"). The Plugins tab's sub-pages are values
  // of the same key: `skills`, `hooks` and `workbenches` select the Plugins tab on their own
  // sub-page. A switch of either only writes the address, so it is a navigation: while the open
  // tab holds unsaved edits the app's leave guard asks before it happens, and the tab on screen
  // never runs ahead of the address it would leave.
  const [searchParams, setSearchParams] = useSearchParams();
  const subPage = resolvePluginsSubPage(searchParams.get("tab"));
  /** The machine the Agent lives on (`?machine=`); null for this server. */
  const machineId = machineInSearch(searchParams);
  /**
   * The config and its load failure, each tagged with the Agent it was read for — on the machine
   * it was read from, since the same id on another server is another Agent.
   */
  const pageScope = scopeKey(projectId, agentId, machineId);
  const [dataRead, setDataRead] = useState<Scoped<AgentConfigResponse> | null>(null);
  const data = scopedValue(dataRead, pageScope);
  /** What this server's list says of the Agent, for the header and the tabs until the config is read. */
  const listed = machineId === null ? agents.find((a) => a.agentId === agentId) : undefined;
  /** The system Agent has only its read-only overview and its system apps (system-agent-settings.tsx). */
  const system = (data?.config ?? listed)?.system === true;
  const tabs = system ? TABS.filter((t) => t.key === "overview" || t.key === "plugins") : TABS;
  const tab: TabKey = resolveTabKey(searchParams.get("tab"), tabs, "overview", SUBPAGE_TABS);
  const machines = useMachines();
  /** Whether that machine can be asked right now; null for this server, which always can. */
  const link = machineId === null ? null : machineLink(machines.state, machines.settled, machineId);
  /** The machine's ssh alias, for the header; its id until the list has named it. */
  const machineLabel =
    machineId === null
      ? null
      : (machines.state?.machines.find((m) => !m.local && m.machineId === machineId)?.alias ??
        machineId);
  /** The page can read the Agent: on this server, or on a connected machine. */
  const reachable = link === null || link === "connected";
  /** This server's Agent list moves with a write here; a machine's is read when its page is next shown. */
  const reloadAgents = useCallback(
    () => (machineId === null ? reloadHere() : Promise.resolve()),
    [machineId, reloadHere],
  );
  const avatarSrc = useAgentAvatarSrc();
  /** The Agent's own picture, from the list that names it; undefined draws the default. */
  const picture = avatarSrc(agentId, machineId);
  // A machine's list is what the header's picture is looked up in: read it as the page opens,
  // once the machine can be asked (it is answered from the store when it answered moments ago).
  useEffect(() => {
    if (projectId === null || machineId === null || !reachable) return;
    readMachineAgents(projectId, machineId).catch(() => undefined);
  }, [projectId, machineId, reachable]);
  /** After the picture changed: the list it is looked up in is read again, here or on the machine. */
  const avatarChanged = useCallback(async () => {
    if (projectId === null) return;
    if (machineId === null) {
      await reloadHere();
      return;
    }
    publishMachineAgentsChanged(machineId);
    await readMachineAgents(projectId, machineId).catch(() => undefined);
  }, [projectId, machineId, reloadHere]);
  /**
   * Writes the tab, or the Plugins tab's sub-page, into `?tab=` (replacing the history entry,
   * keeping the other params but the open plugin detail, which belongs to the page it was on).
   */
  const switchTab = useCallback(
    (next: TabKey | PluginsSubPage) => {
      setSearchParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set("tab", next);
          p.delete(PLUGIN_PARAM);
          return p;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  // Only the initial config load failure renders inline (the page can't show without it); saves/imports report via toast.
  const [errorRead, setErrorRead] = useState<Scoped<ReactNode> | null>(null);
  const error = scopedValue(errorRead, pageScope);
  /** The failed read was a 404: the Agent does not exist here (or was deleted while open). */
  const [missing, setMissing] = useState(false);

  const load = useCallback(
    async (opts?: { keepStale?: boolean; keepError?: boolean }) => {
      const scope = scopeKey(projectId, agentId, machineId);
      if (!projectId || !agentId || scope === null || !reachable) return;
      // keepStale refreshes in place: dropping data would skeleton the page, unmount the tab
      // tree and lose unsaved editor state. Identity changes and whole-state replacements
      // (import / config reset) still clear, so no stale agent's config ever shows — and an
      // answer is tagged with the Agent it was asked about, so a late one for the Agent just
      // left is never read as this one's.
      if (!opts?.keepStale) setDataRead(null);
      // keepError: Retry stands beside the message until the answer is there.
      if (!opts?.keepError) setErrorRead(null);
      await api
        .getAgentConfig(projectId, agentId, machineId)
        .then((res) => setDataRead(scoped(scope, res)))
        .catch((e: unknown) => {
          setMissing(e instanceof ApiError && e.status === 404);
          setErrorRead(
            scoped(scope, failureNode(e, { what: "an Agent's settings could not be loaded" })),
          );
        });
    },
    [projectId, agentId, machineId, reachable],
  );

  useEffect(() => {
    if (!switchedAway) void load();
  }, [load, switchedAway]);

  const [asking, setAsking] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const retried = useRef(false);
  const retry = async () => {
    retried.current = true;
    setAsking(true);
    // The same answer may come back within a frame or two: it is seen to have been asked for.
    await Promise.all([load({ keepError: true }), new Promise((done) => setTimeout(done, 400))]);
    setAsking(false);
  };
  // Retry goes as the answer comes, the Agent or that there is none: the focus it leaves on nothing
  // goes to the page's header.
  useLayoutEffect(() => {
    if (data === null && !missing) return;
    if (retried.current && document.activeElement === document.body)
      top.current?.focus({ preventScroll: true });
    retried.current = false;
  }, [data, missing]);

  /** Memory-tab config writes (switch, placeholder insert, prompt save): refresh the page's config copy without unmounting the tabs. */
  const refreshConfig = useCallback(() => void load({ keepStale: true }), [load]);

  /** A replace from file landed (the dialog said so): it overwrote the entire Agent State, so every tab's data needs a refresh. */
  const onImported = useCallback(() => void load(), [load]);

  /** Config reset succeeded: the whole system_config.yaml was replaced, so reload every tab's data (and the list's tool counts). */
  const onConfigReset = useCallback(() => {
    toastSuccess(S.agent.resetConfigDone);
    void load();
    void reloadAgents();
  }, [load, reloadAgents]);

  /**
   * Kernel update succeeded: refresh in place (keepStale keeps the Overview mounted so its
   * kept-fields report stays visible; the other tabs re-seed on their next mount) and reload
   * the list for its outdated markers. The toast comes from the Overview tab, which holds
   * the merge report.
   */
  const onKernelUpdated = useCallback(() => {
    void load({ keepStale: true });
    void reloadAgents();
  }, [load, reloadAgents]);

  /**
   * One config write from a tab. Resolves with the stored config, which the tab adopts as its
   * new baseline; a refused write toasts why and resolves with null, leaving the tab's draft as
   * it was — still dirty.
   */
  const save = useCallback(
    async (update: AgentConfigUpdateRequest): Promise<AgentConfigResponse | null> => {
      const scope = scopeKey(projectId, agentId, machineId);
      if (!projectId || !agentId || scope === null) return null;
      try {
        const res = await api.putAgentConfig(projectId, agentId, update, machineId);
        setDataRead(scoped(scope, res));
        // Compaction is the one section core re-reads at every compaction checkpoint, so a save
        // that changed nothing else lands on a running conversation right away; everything else
        // still waits for that conversation's next context. The test is "only compaction", not
        // "compaction among others" — a mixed save is only as immediate as its slowest field.
        const changed = update.config ?? {};
        const compactionOnly =
          update.agentsMd === undefined &&
          Object.keys(changed).length === 1 &&
          changed.compaction !== undefined;
        toastSuccess(compactionOnly ? S.agent.savedTakesEffectNow : S.agent.savedTakesEffect);
        // Name/description changes affect the breadcrumb and list display, an author change
        // moves the card to another group, and a builtin-tools change moves its tool count.
        if (
          update.config?.name !== undefined ||
          update.config?.description !== undefined ||
          update.config?.author !== undefined ||
          update.config?.toolsBuiltin !== undefined
        ) {
          void reloadAgents();
        }
        return res;
      } catch (e) {
        toastApiError(e);
        return null;
      }
    },
    [projectId, agentId, machineId, reloadAgents],
  );

  // Switched away: nothing of the Agent renders, so no tab asks the new Project about it while
  // the navigation above takes the page to the Agents list.
  if (switchedAway) return null;
  if (noProjects) return <NoProjectState />;
  const back = (
    <Button
      variant="ghost"
      size="sm"
      className="-ms-2 self-start text-muted-foreground"
      onClick={() => navigate("/agents")}
    >
      <ArrowLeftIcon aria-hidden />
      {S.agent.backToList}
    </Button>
  );
  /** The id under the title: data, in the code face. A machine's Agent names the machine after it. */
  const idLine = (
    <PageHeaderDescription className="font-mono text-xs">
      {agentId}
      {machineLabel !== null && ` ${S.chat.machineTag(machineLabel)}`}
    </PageHeaderDescription>
  );
  // One frame, whatever stands in it: a header that was made anew as the config came would lose the
  // focus, and one that came only then would push the page down.
  const frame = (title: ReactNode, content: ReactNode) => (
    <PageColumn width="sm" className="no-scrollbar">
      <div ref={top} tabIndex={-1} className="flex flex-col gap-2 outline-none">
        {back}
        <PageHeader>
          <PageHeaderMedia>
            <AgentAvatar id={agentId} size={AGENT_AVATAR_PREVIEW_SIZE} src={picture} />
          </PageHeaderMedia>
          <PageHeaderContent>
            <PageHeaderTitle>{title}</PageHeaderTitle>
            {idLine}
          </PageHeaderContent>
        </PageHeader>
      </div>
      {content}
    </PageColumn>
  );
  const facts = data?.config ?? listed;
  /** Neither the list nor the config is read: its name and its tabs (the system Agent has few) are not known. */
  const unknown = facts === undefined;
  const name = unknown ? S.agent.settings : system ? S.agent.systemName : (facts.name ?? agentId);
  /** The title's place, without a word, while something can still say the name. */
  const unnamed = (
    <>
      <span className="sr-only">{S.common.loading}</span>
      <Skeleton aria-hidden className="w-32">
        A
      </Skeleton>
    </>
  );
  // A machine that cannot be asked: say why, under the page's own header, rather than show a
  // copy of the Agent that may no longer be what that machine holds.
  if (link !== null && link !== "connected" && link !== "unknown") {
    return frame(
      name,
      <p className="text-sm text-muted-foreground">{remoteAgentsEmpty(link, null)}</p>,
    );
  }
  if (error && !data) {
    // The page cannot show without the Agent: say so in the page's frame, whose way back stays.
    return frame(
      name,
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BotOffIcon aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{missing ? S.agent.notFoundTitle : S.agent.openFailedTitle}</EmptyTitle>
          <EmptyDescription className="text-foreground">{error}</EmptyDescription>
        </EmptyHeader>
        {!missing && (
          <EmptyContent>
            <Button
              variant="outline"
              disabled={asking}
              focusableWhenDisabled
              onClick={() => void retry()}
            >
              {/* The spinner stands over the word, so the button keeps its width. */}
              <span className={asking ? "opacity-0" : undefined}>{S.common.retry}</span>
              {asking && <Spinner className="absolute" />}
            </Button>
          </EmptyContent>
        )}
      </Empty>,
    );
  }

  return frame(
    unknown ? unnamed : name,
    <>
      {/* The kernel update action lives in the Overview tab's Kernel section, so the trail
          from the Agents list has to cross the tab strip to reach it: the Overview tab says there
          is an update, and which in its name for screen readers. */}
      <div className="flex flex-col gap-4">
        {unknown ? (
          <Skeleton className="w-full">
            <Tabs value="">
              <TabsList variant="line" className="w-full justify-start">
                <TabsTrigger value="any">{S.agent.settings}</TabsTrigger>
              </TabsList>
            </Tabs>
          </Skeleton>
        ) : (
          <Tabs
            value={tab}
            onValueChange={(next) => {
              if (next !== tab) switchTab(next as TabKey);
            }}
          >
            <TabsList variant="line" overflow="menu" className="w-full justify-start">
              {tabs.map((t) => (
                <TabsTrigger key={t.key} value={t.key}>
                  {t.label}
                  {t.key === "overview" && facts.kernelOutdated && !system && (
                    <>
                      <Badge aria-hidden variant="secondary">
                        {S.todo.countUpdates(1)}
                      </Badge>
                      <span className="sr-only">{S.agent.kernelOutdatedHint}</span>
                    </>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
        {!data || !projectId ? (
          <Loading>
            <Skeleton className="h-6 w-64 max-w-full" />
            <Skeleton className="h-32 w-full" />
          </Loading>
        ) : (
          <AgentLocationContext.Provider value={machineId}>
            <div>
              {tab === "overview" && system && <SystemAgentOverview data={data} />}
              {tab === "overview" && !system && (
                <OverviewTab
                  data={data}
                  agentId={agentId}
                  picture={picture}
                  onAvatarChanged={avatarChanged}
                  onSave={save}
                  onImported={onImported}
                  onConfigReset={onConfigReset}
                  onKernelUpdated={onKernelUpdated}
                />
              )}
              {tab === "prompt" && <PromptTab data={data} onSave={save} />}
              {tab === "memory" && <MemoryTab agentId={agentId} onConfigChanged={refreshConfig} />}
              {tab === "runtime" && <RuntimeTab data={data} onSave={save} projectId={projectId} />}
              {tab === "tools" && (
                <div className="flex flex-col gap-10">
                  <ToolsTab data={data} onSave={save} />
                  {/* MCP Servers persist vault-style (immediately, own dialogs) — separate from the
                    builtin table's Save button, so it lives beside ToolsTab, not inside it. */}
                  <McpServersSection agentId={agentId} initial={data.config.mcpServers} />
                </div>
              )}
              {tab === "plugins" && (
                <PluginsTab
                  key={`${projectId}:${machineId ?? ""}:${agentId}`}
                  agentId={agentId}
                  system={system}
                  subPage={system && subPage === "hooks" ? "plugins" : subPage}
                  onSubPage={switchTab}
                  onConfigChanged={refreshConfig}
                />
              )}
              {tab === "vault" && <VaultTab agentId={agentId} onConfigChanged={refreshConfig} />}
              {tab === "schedules" && (
                <SchedulesTab agentId={agentId} onConfigChanged={refreshConfig} />
              )}
              {tab === "api" && (
                <ApiTab
                  projectId={projectId}
                  agentId={agentId}
                  isOwner={currentProject?.role === "owner"}
                />
              )}
            </div>
          </AgentLocationContext.Provider>
        )}
      </div>
    </>,
  );
}

/** The page's config write: the stored config on success, null once a refusal has been toasted. */
type SaveFn = (update: AgentConfigUpdateRequest) => Promise<AgentConfigResponse | null>;

/** After a Save that found errors: the caret goes to the first field that now says so. */
function focusFirstInvalid(root: HTMLElement | null) {
  requestAnimationFrame(() => root?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}

/**
 * A form tab's Save and Reset. Save is live while the draft differs from the stored values, and
 * pressing it checks the draft (an invalid one says so under its fields and writes nothing);
 * Reset puts the stored values back without asking, and is live only while there is something
 * to put back.
 */
function SaveRow({
  dirty,
  busy,
  onSave,
  onReset,
}: {
  dirty: boolean;
  busy: boolean;
  onSave: () => void;
  onReset: () => void;
}) {
  return (
    // Reset, then the primary Save at the trailing edge: the order every form in the app uses.
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button variant="outline" unchanged={!dirty} disabled={busy} onClick={onReset}>
        {S.common.reset}
      </Button>
      <Button unchanged={!dirty} disabled={busy} onClick={onSave}>
        {busy && <Spinner />}
        {S.common.save}
      </Button>
    </div>
  );
}

/**
 * A labelled text field of a form tab: the label (with its "?" when there is something to
 * ask), the box, and under it the error once there is one, else the hint.
 */
function TextField({
  label,
  info,
  hint,
  error,
  value,
  onChange,
  mono = false,
  numeric = false,
  disabled = false,
}: {
  label: string;
  info?: string;
  hint?: string;
  error?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  mono?: boolean;
  numeric?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id} info={info}>
        {label}
      </FieldLabel>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        {...(invalid || hint !== undefined ? { "aria-describedby": under } : {})}
        {...(numeric ? { inputMode: "numeric" as const } : {})}
        className={cn(mono && "font-mono", numeric && "tabular-nums")}
        onChange={(e) => onChange(e.target.value)}
      />
      {invalid ? (
        <FieldError id={under}>{error}</FieldError>
      ) : (
        hint !== undefined && <FieldDescription id={under}>{hint}</FieldDescription>
      )}
    </Field>
  );
}

/** One choice of a menu field: what the trigger shows, and the line under it in the list. */
interface MenuChoice<T extends string> {
  value: T;
  label: string;
  description?: string;
}

/** A select whose options each carry a line saying what they mean. */
function MenuSelect<T extends string>({
  id,
  value,
  options,
  onChange,
  disabled = false,
  ariaLabel,
  className,
}: {
  id?: string;
  value: T;
  options: ReadonlyArray<MenuChoice<T>>;
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <Select
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next as T);
      }}
    >
      <SelectTrigger
        id={id}
        className={cn("w-full", className)}
        {...(ariaLabel !== undefined ? { "aria-label": ariaLabel } : {})}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            <span className="block">{o.label}</span>
            {o.description !== undefined && (
              <span className="block text-xs text-muted-foreground">{o.description}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Runs one tab save with its busy flag; the form takes the stored answer when there is one. */
async function saveWith<T>(
  setBusy: (busy: boolean) => void,
  form: Pick<FormDraft<T>, "save">,
  run: () => Promise<AgentConfigResponse | null>,
  draftOf: (res: AgentConfigResponse) => T,
): Promise<void> {
  setBusy(true);
  try {
    await form.save(async () => {
      const res = await run();
      return res === null ? null : draftOf(res);
    });
  } finally {
    setBusy(false);
  }
}

interface OverviewDraft {
  name: string;
  description: string;
  author: AgentAuthor;
}

const overviewDraftOf = (config: AgentConfigDto): OverviewDraft => ({
  name: config.name ?? "",
  description: config.description ?? "",
  // An older server reports no author; its Agents read as made by a person.
  author: config.author ?? "user",
});

/** What Save sends: the two text fields trimmed. */
const trimOverview = (draft: OverviewDraft): OverviewDraft => ({
  ...draft,
  name: draft.name.trim(),
  description: draft.description.trim(),
});

function OverviewTab({
  data,
  agentId,
  picture,
  onAvatarChanged,
  onSave,
  onImported,
  onConfigReset,
  onKernelUpdated,
}: {
  data: AgentConfigResponse;
  agentId: string;
  /** The Agent's own picture; undefined draws the default. */
  picture: string | undefined;
  /** The picture was written: the list it is looked up in is read again. */
  onAvatarChanged: () => Promise<void>;
  onSave: SaveFn;
  onImported: () => void;
  onConfigReset: () => void;
  onKernelUpdated: () => void;
}) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  const machineId = useAgentLocation();
  const form = useFormDraft(overviewDraftOf(data.config), { normalize: trimOverview });
  const [saving, setSaving] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [kernelOpen, setKernelOpen] = useState(false);
  const [kernelUpdating, setKernelUpdating] = useState(false);
  /** Last kernel update's merge report (kept fields listed under the section until the next full reload). */
  const [kernelResult, setKernelResult] = useState<AgentKernelUpdateResponse | null>(null);

  const runReset = async () => {
    if (!projectId) return;
    setResetting(true);
    try {
      await api.resetAgentConfig(projectId, agentId, machineId);
      setResetOpen(false);
      onConfigReset();
    } catch (e) {
      toastApiError(e);
    } finally {
      setResetting(false);
    }
  };

  const runKernelUpdate = async () => {
    if (!projectId) return;
    setKernelUpdating(true);
    try {
      const res = await api.kernelUpdateAgentConfig(projectId, agentId, machineId);
      setKernelOpen(false);
      setKernelResult(res);
      toastSuccess(S.agent.kernelUpdateDone(res.kernelVersion, res.advanced.length));
      onKernelUpdated();
    } catch (e) {
      toastApiError(e);
    } finally {
      setKernelUpdating(false);
    }
  };

  /** Sends the trimmed fields that differ from the stored ones. */
  const submit = () => {
    const draft = trimOverview(form.draft);
    const stored = trimOverview(form.baseline);
    const config: NonNullable<AgentConfigUpdateRequest["config"]> = {};
    if (draft.name !== stored.name) config.name = draft.name;
    if (draft.description !== stored.description) config.description = draft.description;
    if (draft.author !== stored.author) config.author = draft.author;
    void saveWith(
      setSaving,
      form,
      () => onSave({ config }),
      (res) => overviewDraftOf(res.config),
    );
  };

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-6">
        {/* The avatar is outside the draft below: it saves on crop confirm, and the Save row
            answers only for the name and the description. */}
        {projectId && (
          <AgentAvatarField
            projectId={projectId}
            agentId={agentId}
            machineId={machineId}
            picture={picture}
            onChanged={onAvatarChanged}
          />
        )}
        <FieldGroup className="gap-4">
          <TextField
            label={S.common.name}
            value={form.draft.name}
            onChange={(name) => form.patch({ name })}
          />
          <Field>
            <FieldLabel htmlFor={`${agentId}-description`}>{S.agent.description}</FieldLabel>
            <Textarea
              id={`${agentId}-description`}
              rows={3}
              value={form.draft.description}
              onChange={(e) => form.patch({ description: e.target.value })}
            />
          </Field>
          {/* A field of the overview form like the two above: Save writes it, Reset puts it back. */}
          <Field>
            <FieldLabel htmlFor={`${agentId}-author`} info={S.agent.authorInfo}>
              {S.agent.authorLabel}
            </FieldLabel>
            <MenuSelect<AgentAuthor>
              id={`${agentId}-author`}
              value={form.draft.author}
              options={AGENT_AUTHORS.map((author) => ({
                value: author,
                label: S.agent.authors[author],
              }))}
              onChange={(author) => form.patch({ author })}
              className="w-full sm:max-w-64"
            />
          </Field>
        </FieldGroup>
        <SaveRow dirty={form.dirty} busy={saving} onSave={submit} onReset={form.reset} />
      </div>

      <AgentStateSection data={data}>
        <>
          <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
            {S.agent.exportOpen}
          </Button>
          {isOwner && (
            <Button variant="outline" size="sm" onClick={() => setReplaceOpen(true)}>
              {S.agent.replaceOpen}
            </Button>
          )}
        </>
      </AgentStateSection>

      {/* The kernel: the defaults generation the config is based on, with its two maintenance
          actions — update (a smart merge, live only when behind) and restore defaults
          (destructive). Both confirm first, below. */}
      <Card>
        <CardHeader className={CARD_HEADER_STACKED}>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {S.agent.kernelTitle}
            {data.config.kernelOutdated && (
              <Badge variant="info">{S.agent.kernelOutdatedHint}</Badge>
            )}
          </CardTitle>
          <CardDescription>
            <MetaLine className="font-mono">
              {data.config.kernelOutdated ? (
                <>
                  <MetaLineItem>
                    {S.agent.kernelCurrent} {data.config.kernelVersion ?? S.agent.kernelLegacy}
                  </MetaLineItem>
                  <MetaLineItem>
                    {S.agent.kernelLatest} {data.config.kernelLatest}
                  </MetaLineItem>
                </>
              ) : (
                <>
                  <MetaLineItem>{data.config.kernelVersion}</MetaLineItem>
                  <MetaLineItem className="font-sans">{S.agent.kernelUpToDate}</MetaLineItem>
                </>
              )}
            </MetaLine>
          </CardDescription>
          <CardAction className={cn("flex flex-wrap justify-end gap-2", CARD_ACTION_UNDER_TITLE)}>
            <Button
              variant="outline"
              size="sm"
              disabled={kernelUpdating || !data.config.kernelOutdated}
              onClick={() => setKernelOpen(true)}
            >
              {S.agent.kernelUpdateAction}
              {data.config.kernelOutdated && (
                <span className="sr-only">, {S.agent.kernelOutdatedHint}</span>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-destructive"
              disabled={resetting}
              onClick={() => setResetOpen(true)}
            >
              {S.agent.resetConfigAction}
            </Button>
          </CardAction>
        </CardHeader>
        {/* Merge report: which fields the last update kept because customized. */}
        {kernelResult !== null && kernelResult.kept.length > 0 && (
          <CardContent className="text-sm text-muted-foreground">
            {S.agent.kernelUpdateKeptIntro}
            {kernelResult.kept.map(kernelTabLabel).join(S.agent.kernelListSeparator)}
          </CardContent>
        )}
      </Card>

      <DialogPresence when={projectId && exportOpen ? projectId : null}>
        {(projectId, presence) => (
          <AgentExportDialog
            {...presence}
            projectId={projectId}
            agentId={agentId}
            agentName={data.config.name || agentId}
            machineId={machineId}
            onClose={() => setExportOpen(false)}
          />
        )}
      </DialogPresence>
      <DialogPresence when={projectId && replaceOpen ? projectId : null}>
        {(projectId, presence) => (
          <AgentImportDialog
            {...presence}
            projectId={projectId}
            replace={{ agentId, name: data.config.name || agentId }}
            machineId={machineId}
            onClose={() => setReplaceOpen(false)}
            onImported={onImported}
          />
        )}
      </DialogPresence>

      {/* Kernel update confirmation: lossless by design, but it still rewrites config fields —
          confirm-first like the sibling reset, with the primary (overwrite) tone. */}
      <ConfirmDialog
        open={kernelOpen}
        title={S.agent.kernelUpdateTitle}
        busy={kernelUpdating}
        tone="primary"
        onClose={() => setKernelOpen(false)}
        onConfirm={() => void runKernelUpdate()}
        confirmLabel={S.agent.kernelUpdateAction}
      >
        {S.agent.kernelUpdateConfirmBody}
      </ConfirmDialog>

      {/* Reset confirmation: overwriting customizations with the defaults is destructive. */}
      <ConfirmDialog
        open={resetOpen}
        title={S.agent.resetConfigTitle}
        busy={resetting}
        onClose={() => setResetOpen(false)}
        onConfirm={() => void runReset()}
        confirmLabel={S.agent.resetConfigAction}
      >
        {S.agent.resetConfigConfirmBody}
      </ConfirmDialog>
    </div>
  );
}

/** The props every form tab takes: the loaded config and the page's save. */
interface FormTabProps {
  data: AgentConfigResponse;
  onSave: SaveFn;
}

interface PromptDraft {
  agentsMd: string;
  systemPrompt: string;
}

const promptDraftOf = (res: AgentConfigResponse): PromptDraft => ({
  agentsMd: res.agentsMd,
  systemPrompt: res.config.systemPrompt,
});

function PromptTab({ data, onSave }: FormTabProps) {
  // Both editors compare exactly: whitespace is part of a prompt.
  const form = useFormDraft(promptDraftOf(data));
  const [saving, setSaving] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    const update: AgentConfigUpdateRequest = {};
    if (form.draft.agentsMd !== form.baseline.agentsMd) update.agentsMd = form.draft.agentsMd;
    if (form.draft.systemPrompt !== form.baseline.systemPrompt) {
      update.config = { systemPrompt: form.draft.systemPrompt };
    }
    void saveWith(
      setSaving,
      form,
      () => onSave(update),
      promptDraftOf,
    );
  };

  /**
   * Quickly insert a placeholder at the system_prompt cursor position (appends to the
   * end when unfocused). Prefers execCommand insertText — it writes to the browser's
   * undo stack (undoable with Ctrl/⌘+Z) and fires an input event, which the
   * controlled onChange syncs into the draft; falls back to directly editing the draft when
   * unsupported (no undo).
   */
  const insertPlaceholder = (ph: string) => {
    const el = promptRef.current;
    if (el) {
      el.focus();
      // execCommand is deprecated but still the only available way to preserve the textarea's native undo stack.
      const inserted = document.execCommand?.("insertText", false, ph);
      if (inserted) return; // onChange will update the draft from e.target.value
    }
    const value = form.draft.systemPrompt;
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    form.patch({ systemPrompt: value.slice(0, start) + ph + value.slice(end) });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const caret = start + ph.length;
      el.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="agent-agents-md">{S.agent.agentsMd}</FieldLabel>
          <Textarea
            id="agent-agents-md"
            rows={14}
            className="font-mono text-xs"
            value={form.draft.agentsMd}
            onChange={(e) => form.patch({ agentsMd: e.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="agent-system-prompt">{S.agent.systemPrompt}</FieldLabel>
          <Textarea
            ref={promptRef}
            id="agent-system-prompt"
            rows={12}
            className="font-mono text-xs"
            value={form.draft.systemPrompt}
            onChange={(e) => form.patch({ systemPrompt: e.target.value })}
          />
        </Field>
      </FieldGroup>
      <FieldSet>
        <FieldLegend variant="label">{S.agent.placeholdersTitle}</FieldLegend>
        <DescriptionList size="sm">
          {S.agent.placeholders.map(([ph, desc]) => (
            <DescriptionListItem key={ph}>
              <DescriptionListTerm>
                <Tip label={S.agent.insertPlaceholder}>
                  <Button
                    variant="outline"
                    size="xs"
                    className="font-mono"
                    onClick={() => insertPlaceholder(ph)}
                  >
                    {ph}
                  </Button>
                </Tip>
              </DescriptionListTerm>
              <DescriptionListDetails>{desc}</DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
      </FieldSet>
      <SaveRow dirty={form.dirty} busy={saving} onSave={submit} onReset={form.reset} />
    </div>
  );
}

function RuntimeTab({ data, onSave, projectId }: FormTabProps & { projectId: string }) {
  const machineId = useAgentLocation();
  const [projectThinking, setProjectThinking] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setProjectThinking(null);
    void api.getChatDefaults(projectId, machineId).then(
      (res) => {
        if (!cancelled) setProjectThinking(effectiveThinkingLevel("", res.thinkingLevel));
      },
      (error: unknown) => {
        if (!cancelled) toastApiError(error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, machineId]);
  const cfg = data.config;
  // A server that predates the tool rounds and the two texts reports none of them (a machine on
  // an older server): their fields stay off rather than offering an edit it would drop.
  const reported = {
    maxRounds: cfg.compaction?.maxRounds !== undefined,
    reminder: cfg.compaction?.reminder !== undefined,
    handoffNote: cfg.compaction?.handoffNote !== undefined,
  };
  // The six numbers, the two menus and the three texts are one form: the menus sit inside it,
  // so they save with it (a menu that stood alone in its row would write at once instead).
  const form = useFormDraft(runtimeDraftOf(cfg), { normalize: normalizeRuntime });
  const errors = runtimeErrors(form.draft, form.baseline);
  const [saving, setSaving] = useState(false);
  // Checked on Save; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  /** A number box's inline error, once Save was pressed. */
  const errorOf = (field: RuntimeNumberField): string | undefined => {
    if (!submitted) return undefined;
    const error = errors?.[field];
    if (error === "invalid") {
      return field === "maxRounds" ? S.agent.maxRoundsInvalid : S.agent.numberInvalid;
    }
    if (error === "cannotClear") return S.agent.numberCannotClear;
    return undefined;
  };
  const setNumber = (field: RuntimeNumberField, value: string) =>
    form.patch({ [field]: value } as Partial<RuntimeDraft>);

  /** Sends the keys that differ from the stored config, and nothing else. */
  const submit = () => {
    setSubmitted(true);
    if (errors !== null) {
      focusFirstInvalid(root.current);
      return;
    }
    const config = runtimeUpdateOf(form.draft, form.baseline);
    void saveWith(
      setSaving,
      form,
      () => onSave({ config }),
      (res) => runtimeDraftOf(res.config),
    );
  };

  const thinkingLevel = form.draft.thinkingLevel || projectThinking;
  const compactionModeOptions: MenuChoice<string>[] = S.agent.compactionModeOptions.map(
    ([value, description]) => ({
      value,
      label: S.agent.compactionModeNames[value] ?? value,
      description,
    }),
  );

  return (
    <div ref={root} className="flex flex-col gap-10">
      <FieldGroup className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <TextField
          label={S.agent.maxTurns}
          hint={S.agent.maxTurnsHint}
          value={form.draft.maxTurns}
          error={errorOf("maxTurns")}
          onChange={(v) => setNumber("maxTurns", v)}
          numeric
        />
        <TextField
          label={S.agent.maxTokens}
          hint={S.agent.maxTokensHint}
          value={form.draft.maxTokens}
          error={errorOf("maxTokens")}
          onChange={(v) => setNumber("maxTokens", v)}
          numeric
        />
        <Field className="min-w-0">
          <FieldLabel>{S.chat.thinkingLevel}</FieldLabel>
          <ThinkingLevelSelect
            variant="form"
            value={thinkingLevel}
            onChange={(thinkingLevel) => form.patch({ thinkingLevel })}
            disabled={saving}
            {...(cfg.model?.thinkingLevel !== undefined
              ? { storedLevel: cfg.model.thinkingLevel }
              : {})}
          />
        </Field>
        <TextField
          label={S.agent.timeoutMs}
          info={S.agent.timeoutMsHint}
          value={form.draft.timeoutMs}
          error={errorOf("timeoutMs")}
          onChange={(v) => setNumber("timeoutMs", v)}
          numeric
        />
      </FieldGroup>

      <FieldSeparator />
      <FieldSet>
        <FieldLegend>{S.agent.compaction}</FieldLegend>
        <div className="flex flex-col gap-4">
          <FieldGroup className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              label={S.agent.maxContextLength}
              info={S.agent.maxContextLengthHint}
              value={form.draft.maxContextLength}
              error={errorOf("maxContextLength")}
              onChange={(v) => setNumber("maxContextLength", v)}
              numeric
            />
            <TextField
              label={S.agent.maxSessionTurns}
              info={S.agent.maxSessionTurnsHint}
              value={form.draft.maxSessionTurns}
              error={errorOf("maxSessionTurns")}
              onChange={(v) => setNumber("maxSessionTurns", v)}
              numeric
            />
            <Field>
              <FieldLabel htmlFor={`${projectId}-compaction-mode`}>
                {S.agent.compactionMode}
              </FieldLabel>
              <MenuSelect<string>
                id={`${projectId}-compaction-mode`}
                value={form.draft.mode || "summarize"}
                onChange={(mode) => form.patch({ mode })}
                options={compactionModeOptions}
              />
            </Field>
            {reported.maxRounds && (
              <TextField
                label={S.agent.maxRounds}
                info={S.agent.maxRoundsInfo}
                hint={S.agent.maxRoundsHint}
                value={form.draft.maxRounds}
                error={errorOf("maxRounds")}
                onChange={(v) => setNumber("maxRounds", v)}
                numeric
              />
            )}
          </FieldGroup>
          <PromptArea
            label={S.agent.compactionPrompt}
            rows={4}
            value={form.draft.prompt}
            onChange={(prompt) => form.patch({ prompt })}
          />
          {reported.reminder && (
            <PromptArea
              label={S.agent.compactionReminder}
              info={S.agent.compactionReminderInfo}
              hint={S.agent.compactionReminderHint}
              tokens={REMINDER_PLACEHOLDERS}
              rows={2}
              value={form.draft.reminder}
              onChange={(reminder) => form.patch({ reminder })}
            />
          )}
          {reported.handoffNote && (
            <PromptArea
              label={S.agent.compactionHandoffNote}
              info={S.agent.compactionHandoffNoteInfo}
              hint={S.agent.compactionHandoffNoteHint}
              tokens={HANDOFF_NOTE_PLACEHOLDERS}
              rows={4}
              value={form.draft.handoffNote}
              onChange={(handoffNote) => form.patch({ handoffNote })}
            />
          )}
        </div>
      </FieldSet>

      <SaveRow
        dirty={form.dirty}
        busy={saving}
        onSave={submit}
        onReset={() => {
          form.reset();
          setSubmitted(false);
        }}
      />
    </div>
  );
}

/**
 * A prompt text of the Runtime tab: its label (and "?"), a mono box, under it the placeholders
 * it may hold as chips that insert at the caret (the Prompt tab's chips), and its hint.
 */
function PromptArea({
  label,
  info,
  hint,
  tokens,
  rows,
  value,
  onChange,
}: {
  label: string;
  info?: string;
  hint?: string;
  tokens?: readonly string[];
  rows: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  /** At the caret (the end when the box never had one), undoable where the browser allows. */
  const insert = (token: string) => {
    const el = box.current;
    if (el) {
      el.focus();
      // execCommand is deprecated but still the only way to keep the textarea's native undo stack.
      if (document.execCommand?.("insertText", false, token)) return;
    }
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return (
    <Field>
      <FieldLabel htmlFor={id} info={info}>
        {label}
      </FieldLabel>
      <Textarea
        ref={box}
        id={id}
        rows={rows}
        className="font-mono text-xs"
        value={value}
        {...(hint !== undefined ? { "aria-describedby": `${id}-hint` } : {})}
        onChange={(e) => onChange(e.target.value)}
      />
      {tokens !== undefined && (
        <div
          role="group"
          aria-label={`${label} ${S.agent.placeholderChips}`}
          className="flex flex-wrap gap-1.5"
        >
          {tokens.map((token) => (
            <Tip key={token} label={S.agent.insertPlaceholderHere}>
              <Button
                variant="outline"
                size="xs"
                className="font-mono"
                onClick={() => insert(token)}
              >
                {token}
              </Button>
            </Tip>
          ))}
        </div>
      )}
      {hint !== undefined && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
    </Field>
  );
}

function ToolsTab({ data, onSave }: FormTabProps) {
  // S is reassigned on language switch (live binding), so read it during render rather than hoisting to a module-level constant.
  const permissionOptions: ReadonlyArray<MenuChoice<ToolPermission>> = [
    {
      value: "r",
      label: S.agent.permissionReadLabel,
      description: S.agent.permissionReadDescription,
    },
    {
      value: "rw",
      label: S.agent.permissionReadWriteLabel,
      description: S.agent.permissionReadWriteDescription,
    },
  ];
  const stored = data.config.toolsBuiltin;
  // The permission menus and the two number columns are the table's draft (see tools-form.ts);
  // the call_description switches are not — each writes at once, alone.
  const form = useFormDraft(toolsDraftOf(stored), { normalize: normalizeTools });
  const errors = toolsErrors(form.draft, form.baseline);
  const [saving, setSaving] = useState(false);
  // Checked on Save; after the first press, as the cells change.
  const [submitted, setSubmitted] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  /** A call_description write in flight: the row it flips and the value it shows meanwhile. */
  const [flip, setFlip] = useState<{ name: string; on: boolean } | null>(null);
  // One write at a time: a flip and a table Save both PUT the whole table, so one landing
  // after the other must not carry the other's stale copy.
  const writing = saving || flip !== null || removing;

  const setRow = (name: string, patch: Partial<ToolRowDraft>) =>
    form.setDraft((rows) => rows.map((r) => (r.name === name ? { ...r, ...patch } : r)));

  /**
   * The switch: the stored table with this one row flipped, written at once. The table's draft
   * beside it stays as typed; a refused write toasts (the page's save) and the switch shows the
   * stored value again.
   */
  const flipCallDescription = async (name: string, on: boolean) => {
    if (writing) return;
    setFlip({ name, on });
    try {
      await onSave({ config: { toolsBuiltin: withCallDescription(stored, name, on) } });
    } finally {
      setFlip(null);
    }
  };

  /** The whole table: the draft laid over the stored rows (a blank cell drops its override). */
  const submit = () => {
    if (writing) return;
    setSubmitted(true);
    if (errors !== null) {
      focusFirstInvalid(root.current);
      return;
    }
    void saveWith(
      setSaving,
      form,
      () => onSave({ config: { toolsBuiltin: toolsUpdateOf(stored, form.draft) } }),
      (res) => toolsDraftOf(res.config.toolsBuiltin),
    );
  };

  const removeTool = async () => {
    if (deleting === null || writing) return;
    const name = deleting;
    const remainingDraft = form.draft.filter((row) => row.name !== name);
    setRemoving(true);
    try {
      const result = await onSave({
        config: { toolsBuiltin: stored.filter((tool) => tool.name !== name) },
      });
      if (result !== null) {
        form.adopt(toolsDraftOf(result.config.toolsBuiltin));
        form.setDraft(remainingDraft);
        setDeleting(null);
      }
    } finally {
      setRemoving(false);
    }
  };

  // The stacked form (a column under 44rem): each row wraps as a flex line, reordered so the
  // name, the switch and delete share the first line, the permission takes the second and the
  // two numbers split the third.
  // In the wide table only (from 44rem), half the kit's cell gutter between columns (the table's
  // outer edges keep it), so every control shows its whole value and placeholder in a 44rem
  // column in both languages. The stacked rows keep no cell padding, so the name and delete sit
  // flush with the fields under them.
  // Every breakpoint below is the one width, 44rem (written out each time, since the class
  // scanner reads literal names): from 44rem the name column keeps at least 150px, a 14ch mono
  // name and its gutters; at 40rem it fell to ~103px and cut 'exec_command' to 'exec_comm…'.
  const tightCells =
    "@min-[44rem]/tools:*:px-1 @min-[44rem]/tools:*:first:ps-2 @min-[44rem]/tools:*:last:pe-2";
  const stackedOnly = "hidden @max-[44rem]/tools:block";
  const stackedRow =
    "@max-[44rem]/tools:flex @max-[44rem]/tools:flex-wrap @max-[44rem]/tools:items-start @max-[44rem]/tools:gap-x-2 @max-[44rem]/tools:gap-y-3 @max-[44rem]/tools:py-3 @max-[44rem]/tools:*:p-0 @max-[44rem]/tools:*:shadow-none @max-[44rem]/tools:not-last:border-b";
  const stacked = {
    name: "@max-[44rem]/tools:order-1 @max-[44rem]/tools:min-w-0 @max-[44rem]/tools:flex-1",
    permission: "@max-[44rem]/tools:order-4 @max-[44rem]/tools:basis-full",
    number: "@max-[44rem]/tools:order-5 @max-[44rem]/tools:min-w-0 @max-[44rem]/tools:flex-1",
    callDescription: "@max-[44rem]/tools:order-2",
    remove: "@max-[44rem]/tools:order-3",
  };

  const cellError = (row: ToolRowDraft, field: ToolNumberField): string | undefined =>
    submitted && errors?.has(`${row.name}/${field}`) === true
      ? S.agent.toolFieldInvalid(
          row.name,
          field === "timeoutMs" ? S.agent.toolTimeout : S.agent.toolMaxOutput,
        )
      : undefined;

  /** A number cell: the box, and under it what is wrong with it. */
  const numberCell = (row: ToolRowDraft, field: ToolNumberField, label: string) => {
    const error = cellError(row, field);
    return (
      <div className="flex min-w-0 flex-col gap-1">
        {/* The column head, said again over the box once the head row is hidden (stacked rows). */}
        <span aria-hidden className={cn(stackedOnly, "text-xs text-muted-foreground")}>
          {label}
        </span>
        <Input
          disabled={writing}
          aria-label={`${row.name} ${label}`}
          aria-invalid={error !== undefined || undefined}
          value={row[field]}
          placeholder={S.agent.toolDefaultValue(TOOL_NUMBER_DEFAULTS[field])}
          inputMode="numeric"
          className="tabular-nums"
          onChange={(e) => setRow(row.name, { [field]: e.target.value })}
        />
        {error !== undefined && (
          <p role="alert" className="text-xs whitespace-normal text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  };

  // A cell's one line: as tall as the row's controls and centred on them, so a name, a switch
  // and the delete button share the inputs' centre line, also when an error grows the row.
  const cellRow = "flex h-8 min-w-0 items-center";
  // A head wraps onto a second line before the table outgrows its column.
  const headClass = "font-normal whitespace-normal text-muted-foreground";

  return (
    <div ref={root} className="@container/tools flex flex-col gap-4">
      {/* Fixed columns that fit a 44rem (704px) column in both languages, the delete column included,
          with the name column left at least 150px wide so no built-in tool name is cut.
          Below that (measured on the tab's column, not the viewport) each tool is a stacked row:
          the name with its switch and delete, the permission across, then the two numbers side
          by side; the head row hides and each control carries its column's name. */}
      <Table className="table-fixed @max-[44rem]/tools:block">
        <colgroup>
          <col />
          <col className="w-31" />
          <col className="w-30" />
          <col className="w-29" />
          <col className="w-22" />
          <col className="w-10" />
        </colgroup>
        <TableHeader className="@max-[44rem]/tools:hidden">
          <TableRow className={tightCells}>
            <TableHead className={headClass}>{S.common.name}</TableHead>
            <TableHead className={headClass}>{S.agent.toolPermission}</TableHead>
            <TableHead className={headClass}>{S.agent.toolTimeout}</TableHead>
            <TableHead className={headClass}>{S.agent.toolMaxOutput}</TableHead>
            <TableHead className={headClass}>
              <span className="flex items-center gap-1">
                {S.agent.toolCallDescription}
                <InfoPopover subject={S.agent.toolCallDescription}>
                  {S.agent.callDescriptionHint}
                </InfoPopover>
              </span>
            </TableHead>
            <TableHead className={headClass}>
              <span className="sr-only">{S.common.actions}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="@max-[44rem]/tools:block">
          {form.draft.map((row) => {
            const tool = stored.find((t) => t.name === row.name);
            return (
              <TableRow key={row.name} className={cn(tightCells, stackedRow)}>
                <TableCell className={cn("align-top", stacked.name)}>
                  <span className={cn(cellRow, "font-mono")}>
                    <span className="truncate">{row.name}</span>
                  </span>
                </TableCell>
                <TableCell className={cn("align-top", stacked.permission)}>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span aria-hidden className={cn(stackedOnly, "text-xs text-muted-foreground")}>
                      {S.agent.toolPermission}
                    </span>
                    <MenuSelect<ToolPermission>
                      ariaLabel={`${row.name} ${S.agent.toolPermission}`}
                      options={permissionOptions}
                      disabled={writing}
                      value={row.permission ?? "rw"}
                      onChange={(permission) => setRow(row.name, { permission })}
                    />
                  </div>
                </TableCell>
                <TableCell className={cn("align-top", stacked.number)}>
                  {numberCell(row, "timeoutMs", S.agent.toolTimeout)}
                </TableCell>
                <TableCell className={cn("align-top", stacked.number)}>
                  {numberCell(row, "maxOutputLength", S.agent.toolMaxOutput)}
                </TableCell>
                <TableCell className={cn("align-top", stacked.callDescription)}>
                  <span className={cn(cellRow, "gap-2")}>
                    <span aria-hidden className={cn(stackedOnly, "text-xs text-muted-foreground")}>
                      {S.agent.toolCallDescription}
                    </span>
                    {/* Per-tool call_description switch (missing = on): shown only for tools whose
                        config schema actually declares the description argument. */}
                    {tool !== undefined && hasDescriptionProperty(tool) ? (
                      <Switch
                        checked={
                          flip?.name === row.name ? flip.on : tool.call_description !== false
                        }
                        disabled={writing}
                        onCheckedChange={(on) => void flipCallDescription(row.name, on)}
                        aria-label={`${row.name} ${S.agent.toolCallDescription}`}
                      />
                    ) : (
                      /* No description argument to ask for: the same control, off and not
                         pressable, with the reason as its hint. */
                      <Tip label={S.agent.toolCallDescriptionUnsupported} wrap>
                        <Switch
                          checked={false}
                          disabled
                          aria-label={`${row.name} ${S.agent.toolCallDescription}`}
                          aria-description={S.agent.toolCallDescriptionUnsupported}
                        />
                      </Tip>
                    )}
                  </span>
                </TableCell>
                <TableCell className={cn("align-top", stacked.remove)}>
                  <span className={cn(cellRow, "justify-end")}>
                    <IconAction
                      icon={Trash2Icon}
                      label={S.agent.deleteToolNamed(row.name)}
                      disabled={writing}
                      destructive
                      onClick={() => setDeleting(row.name)}
                    />
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <ConfirmDialog
        open={deleting !== null}
        title={S.agent.deleteTool}
        onClose={() => {
          if (!removing) setDeleting(null);
        }}
        onConfirm={() => void removeTool()}
        confirmLabel={S.common.delete}
        busy={removing}
      >
        {deleting !== null ? S.agent.deleteToolBody(deleting) : ""}
      </ConfirmDialog>
      <SaveRow
        dirty={form.dirty}
        busy={writing}
        onSave={submit}
        onReset={() => {
          form.reset();
          setSubmitted(false);
        }}
      />
    </div>
  );
}
