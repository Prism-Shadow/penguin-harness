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

import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type {
  AgentConfigDto,
  AgentConfigResponse,
  AgentSummary,
  AgentConfigUpdateRequest,
  AgentKernelUpdateResponse,
} from "@prismshadow/penguin-library-agent/types";
import type { AgentAuthor } from "@prismshadow/penguin-library-plugin/types";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SettingsHero,
  SettingsHeroTitle,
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
  PageHeaderTitle,
  Skeleton,
  Spinner,
  Textarea,
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@prismshadow/penguin-kit";
import { ArrowLeftIcon, BotOffIcon } from "lucide-react";
import { toastSuccess, useFormDraft } from "@prismshadow/penguin-ui";

import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  DRAFT_SESSION_ID,
  useAuth,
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
} from "@prismshadow/penguin-web/internal";
import { prepareNewChatDraft } from "@prismshadow/penguin-web/internal-hub";
import { AgentAvatarField } from "./agent-avatar-field";
import { ConfirmDialog, Loading, PageColumn } from "./kit-parts";

import { PluginsTab } from "./plugins-tab";

import { AgentHome } from "./agent-home";
import { AgentInstructions } from "./agent-instructions";
import { AgentRuntime } from "./agent-runtime";
import { AgentTools } from "./agent-tools";
import { SystemAgentOverview } from "./system-agent-settings";
import {
  PLUGIN_PARAM,
  SUBPAGE_TABS,
  resolvePluginsSubPage,
  type PluginsSubPage,
} from "./plugins-subpages";
import { MemoryTab } from "./memory-tab";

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
  const {
    currentProject,
    noProjects,
    agents,
    reloadAgents: reloadHere,
    setCurrentAgentId,
  } = useProject();
  const { user } = useAuth();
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
  const partPath = (part: string) => {
    const p = new URLSearchParams(searchParams);
    p.set("tab", part);
    return `/agents/${encodeURIComponent(agentId)}?${p}`;
  };
  /** The part on screen; null on the Agent's own page. */
  const part = tab === "overview" ? null : (tabs.find((t) => t.key === tab)?.label ?? null);
  const newChat = () => {
    if (user && projectId) prepareNewChatDraft(user.userId, projectId);
    if (machineId === null) setCurrentAgentId(agentId);
    navigate(`/chat/${DRAFT_SESSION_ID}`, {
      state: machineId === null ? { agentId } : { agentId, workspace: "", machineId },
    });
  };
  // One frame, whatever stands in it: a header that was made anew as the config came would lose the
  // focus, and one that came only then would push the page down.
  const frame = (title: ReactNode, content: ReactNode) => (
    <PageColumn width="sm" className="no-scrollbar">
      <div ref={top} tabIndex={-1} className="outline-none">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem>
                    <BreadcrumbLink render={<Link to="/agents" />}>
                      {S.agent.listTitle}
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    {part === null ? (
                      <BreadcrumbPage>{title}</BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink render={<Link to={partPath("overview")} />}>
                        {title}
                      </BreadcrumbLink>
                    )}
                  </BreadcrumbItem>
                  {part !== null && (
                    <>
                      <BreadcrumbSeparator />
                      <BreadcrumbItem>
                        <BreadcrumbPage>{part}</BreadcrumbPage>
                      </BreadcrumbItem>
                    </>
                  )}
                </BreadcrumbList>
              </Breadcrumb>
            </PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
        {part !== null && (
          <SettingsHero className="pb-1">
            <SettingsHeroTitle>{part}</SettingsHeroTitle>
          </SettingsHero>
        )}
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
        {!data || !projectId ? (
          <Loading>
            <Skeleton className="h-6 w-64 max-w-full" />
            <Skeleton className="h-32 w-full" />
          </Loading>
        ) : (
          <AgentLocationContext.Provider value={machineId}>
            <div>
              {tab === "overview" && system && (
                <SystemAgentOverview
                  data={data}
                  agentId={agentId}
                  picture={picture}
                  summary={listed}
                  partPath={partPath}
                />
              )}
              {tab === "overview" && !system && (
                <OverviewTab
                  data={data}
                  summary={listed}
                  partPath={partPath}
                  onNewChat={newChat}
                  agentId={agentId}
                  picture={picture}
                  onAvatarChanged={avatarChanged}
                  onSave={save}
                  onImported={onImported}
                  onConfigReset={onConfigReset}
                  onKernelUpdated={onKernelUpdated}
                />
              )}
              {tab === "prompt" && <AgentInstructions data={data} onSave={save} />}
              {tab === "memory" && <MemoryTab agentId={agentId} onConfigChanged={refreshConfig} />}
              {tab === "runtime" && (
                <AgentRuntime data={data} onSave={save} projectId={projectId} />
              )}
              {tab === "tools" && (
                <div className="flex flex-col gap-10">
                  <AgentTools data={data} onSave={save} />
                  {/* MCP Servers persist vault-style (immediately, own dialogs) — separate from the
                    builtin table's Save button, so it lives beside AgentTools, not inside it. */}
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

/** Runs one tab save with its busy flag, adopting the stored answer when there is one. */
async function saveWith(
  setBusy: (busy: boolean) => void,
  run: () => Promise<AgentConfigResponse | null>,
  adopt: (res: AgentConfigResponse) => void,
): Promise<void> {
  setBusy(true);
  try {
    const res = await run();
    if (res !== null) adopt(res);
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
  summary,
  partPath,
  onNewChat,
  agentId,
  picture,
  onAvatarChanged,
  onSave,
  onImported,
  onConfigReset,
  onKernelUpdated,
}: {
  data: AgentConfigResponse;
  summary: AgentSummary | undefined;
  partPath: (tab: string) => string;
  onNewChat: () => void;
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
  const [editing, setEditing] = useState(false);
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
      () => onSave({ config }),
      (res) => form.adopt(overviewDraftOf(res.config)),
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {projectId && (
        <AgentHome
          data={data}
          summary={summary}
          projectId={projectId}
          agentId={agentId}
          partPath={partPath}
          picture={picture}
          onNewChat={onNewChat}
          kept={kernelResult?.kept ?? []}
          onEdit={() => setEditing(true)}
          isOwner={isOwner}
          onAuthor={(author) => void onSave({ config: { author } })}
          onKernelUpdate={() => setKernelOpen(true)}
          onExport={() => setExportOpen(true)}
          onReplace={() => setReplaceOpen(true)}
          onReset={() => setResetOpen(true)}
        />
      )}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{S.agent.home.editTitle}</DialogTitle>
          </DialogHeader>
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
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(false)}>
              {S.common.cancel}
            </Button>
            <Button disabled={!form.dirty || saving} onClick={submit}>
              {S.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
