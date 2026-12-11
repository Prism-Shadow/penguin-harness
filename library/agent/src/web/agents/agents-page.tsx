/**
 * Agents list page: entry point for creating,
 * deleting, and editing Agents. Laid out as GitHub-repo-list-style single-column compact rows:
 * one horizontal band of "info | 30-day activity sparkline | button group" per row.
 * Info column has three lines: title line (small avatar + bold name + agentId); single-line
 * truncated description; and a stats line — icon + number only (Session count / tool count) plus
 * relative time (today/yesterday/n days ago), with meaning folded into the hover title; the
 * tool / skill / hook / workbench / memory / vault-key / schedule counts deep-link to the settings
 * page's matching tab or Plugins sub-page (?tab=tools|skills|hooks|workbenches|memory|vault|
 * schedules) and appear in the settings tabs' order. A workbench counts whether or not it is
 * switched on, as a Skill or a hook package counts whatever its switch says: the count is what
 * its sub-page lists.
 * A click anywhere on a card's body goes to the Agent's settings page (lib/card-open.ts), and every
 * control inside it acts on its own; the Agent's name is the link to that page, the keyboard's way in.
 * Buttons sit to the right of the sparkline: "New Chat" (draft state, same as sidebar group
 * header) and "Settings" (goes to settings page) show text labels; "Usage" (deep links via
 * ?agentId= to the usage center), "Export" (agent-export-dialog.tsx) and "Delete" (with
 * confirmation; built-in Agents show a
 * non-interactive light gray placeholder with an undeletable tooltip) are square icon buttons
 * (tooltip shows the full name); "Create Agent" (create-agent-dialog.tsx) fills in name +
 * description and picks what the new Agent starts with — plugins from the library (each one's
 * skills, hook package and MCP servers), and Skills from a project directory's .agents/skills or
 * .claude/skills. A plain new Agent otherwise starts with none. A picked plugin with a stdio MCP
 * server asks before the Agent is created, showing the command it runs on this server.
 *
 * A machine's Agents are that machine's own (lib/agent-location.ts), and they sit in the same
 * list as this server's, the way the sidebar mixes machine Workspaces with local ones: one order
 * for all (lib/machine-agent-lists.ts `mixAgents`), each machine card named `[SSH: alias]` after
 * the Agent's name as a machine's Workspace group is. Every control on such a card acts on that
 * machine — its settings page there, a new chat in its temporary workspace, its delete. A machine
 * out of reach keeps what it was last seen holding on the list, greyed, every control off, with
 * the reason beside the tag and on each control. A connected machine's cards show what it last
 * answered from the first paint, greyed and inert without the plug until it answers in this page
 * load (lib/machine-agent-lists.ts); back on the page later they are live at once.
 *
 * The list is grouped by who made each Agent unless the reader picks no grouping, a choice this
 * browser remembers (agent-groups.ts): collapsible sections in the Plugins page's shape, each
 * card unframed inside its section, employees filed under their author. With no grouping the
 * list is one column, the organizations' employees in a ruled section after it.
 *
 * The list is read again after a delete or a kernel update with the old one on screen: the
 * skeleton only stands in while no list of the Project has arrived yet. A delete answers once the
 * Agent has left every list; its files are removed in the background, on a progress card that
 * appears when that takes a while (agent-deletion-progress.ts).
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Link, useLocation, useNavigate } from "react-router";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type { AgentAuthor } from "@prismshadow/penguin-library-plugin/types";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  SearchInput,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  cn,
  InfoPopover,
} from "@prismshadow/penguin-kit";
import {
  AlarmClockIcon,
  AnvilIcon,
  BookOpenIcon,
  BrainIcon,
  Building2Icon,
  ChartColumnIcon,
  ClockIcon,
  DownloadIcon,
  EllipsisIcon,
  FishingHookIcon,
  KeyRoundIcon,
  LayoutGridIcon,
  MessagesSquareIcon,
  PlugIcon,
  PlusIcon,
  PuzzleIcon,
  RefreshCwIcon,
  SettingsIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UnplugIcon,
  UploadIcon,
  WrenchIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  useAgentAvatarSrc,
  S,
  apiErrorText,
  bulkOutcome,
  cardBodyClick,
  failedList,
  firstFailure,
  formatDateTime,
  formatRelativeDays,
  noticeCounts,
  useDocumentTitle,
  useUpdateBadges,
  dismissTodo,
  useAuth,
  useLocale,
  agentDisplayName,
  useProject,
  agentKey,
  agentSettingsPath,
  mixAgents,
  useMachineAgents,
  type PlacedAgent,
  employmentsOf,
  splitByEmployment,
  holdsSystemAgentId,
  isBuiltinAgent,
  isSystemAgent,
  useSystemApps,
  followAgentDeletion,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import {
  DRAFT_SESSION_ID,
  prepareNewChatDraft,
  AiCreateModal,
  AiCreateButtons,
} from "@prismshadow/penguin-web/internal-hub";
import {
  AGENT_GROUP_BYS,
  groupByAuthor,
  initialAgentsGroupBy,
  initialFoldedAuthors,
  storeAgentsGroupBy,
  storeFoldedAuthors,
  type AgentGroupBy,
} from "./agent-groups";
import { CreateAgentDialog, pluginPickItems } from "./create-agent-dialog";
import { AgentExportDialog } from "./agent-export-dialog";
import { AgentImportDialog } from "./agent-import-dialog";
import type { PluginPickItem } from "./create-agent-dialog";
import { AgentMark, ConfirmDialog, IconAction, Loading, PageColumn, Tip } from "./kit-parts";
import { FoldSection } from "./part-row";
/**
 * The mark an Agent whose public API is on carries after its name: the plug the API wears
 * everywhere (the sidebar's Background rows included), with its meaning in the tooltip and for
 * screen readers. An Agent with the API off carries nothing.
 */
export function AgentApiMark({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;
  return (
    <Tip label={S.agent.apiOn}>
      <span className="inline-flex shrink-0 text-muted-foreground">
        <PlugIcon aria-hidden className="size-3.5" />
        <span className="sr-only">{S.agent.apiOn}</span>
      </span>
    </Tip>
  );
}

/**
 * The 30 days of a card's activity, GitHub Pulse style: the daily active Session counts against
 * zero, a line over a faint fill in the success ink (an Agent in use is a healthy one).
 */
function ActivityLine({ values, label }: { values: readonly number[]; label: string }) {
  const width = 100;
  const height = 30;
  const top = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = (values.length > 0 ? values : [0, 0]).map(
    (v, i) => [i * step, height - 1 - (v / top) * (height - 2)] as const,
  );
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `0,${height} ${line} ${width},${height}`;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      preserveAspectRatio="none"
      className="hidden shrink-0 overflow-visible text-success md:block"
    >
      <polygon points={area} className="fill-current opacity-10" />
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * An Agent's card: a click anywhere on its body goes to the Agent's settings page, while each
 * control inside it (the name's link, New chat, Settings, the stat links, Usage, Delete, the
 * update pill) acts on its own. The card itself is no control; the keyboard's way in is the name
 * (`AgentNameLink`). A machine's Agent whose machine is out of reach opens nothing.
 */
export function AgentCard({
  onOpen,
  dimmed = false,
  children,
}: {
  /** Enters the Agent's settings page; null for one that cannot be reached right now. */
  onOpen: (() => void) | null;
  /** Greyed: a machine's Agent as last seen, while that machine cannot be asked or has not answered yet. */
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <Item
      data-agent-card=""
      data-dimmed={dimmed || undefined}
      className={cn(
        "flex-wrap rounded-none border-0 sm:flex-nowrap",
        onOpen !== null && "cursor-pointer hover:bg-muted/50",
        dimmed && "opacity-60",
      )}
      {...(onOpen === null ? {} : { onClick: cardBodyClick(onOpen) })}
    >
      {children}
    </Item>
  );
}

/**
 * The Agent's name on its card: a link to the Agent's settings page, wherever the Agent lives —
 * the card's keyboard way in, and a real address a middle click opens in a new tab — or plain
 * text for an Agent that cannot be reached right now.
 */
export function AgentNameLink({
  agentId,
  name,
  machineId = null,
  onFollow,
}: {
  agentId: string;
  name: string;
  /** The machine the Agent lives on; null for this server. */
  machineId?: string | null;
  /** What following the link also does (make it the current Agent); null for plain text. */
  onFollow: (() => void) | null;
}) {
  if (onFollow === null)
    return (
      <span data-agent-name="" className="min-w-0 truncate">
        {name}
      </span>
    );
  return (
    <Link
      to={agentSettingsPath(agentId, machineId)}
      onClick={onFollow}
      data-agent-name=""
      className="min-w-0 truncate rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {name}
    </Link>
  );
}

export function AgentsPage() {
  const navigate = useNavigate();
  useDocumentTitle(S.nav.agents);
  const { locale } = useLocale();
  const { user } = useAuth();
  const { currentProject, agents, agentsLoading, reloadAgents, setCurrentAgentId } = useProject();
  const avatarSrc = useAgentAvatarSrc();
  /** The system apps the viewer sees: the system Agent's card counts them. */
  const systemAppCount = useSystemApps().length;
  /**
   * An Agent of the user's holding the id reserved for the system Agent, which the Project then
   * lacks: its owner is asked to move it, the only way the system Agent can be added.
   */
  const heldSystemId =
    currentProject?.role === "owner" ? (agents.find(holdsSystemAgentId) ?? null) : null;
  /** Header search, the Models page's shape: name, id and description, case-insensitive. */
  const [query, setQuery] = useState("");
  /** The header's grouping select and the folded author sections, both remembered per browser. */
  const [groupBy, setGroupBy] = useState<AgentGroupBy>(() => initialAgentsGroupBy());
  const [folded, setFolded] = useState<ReadonlySet<AgentAuthor>>(() => initialFoldedAuthors());
  const chooseGroupBy = (by: AgentGroupBy) => {
    setGroupBy(by);
    storeAgentsGroupBy(by);
  };
  const toggleFold = (author: AgentAuthor) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(author)) next.delete(author);
      else next.add(author);
      storeFoldedAuthors(next);
      return next;
    });
  /** The kernel trail's raised badge, or undefined — the notice under the title acts on it or clears it. */
  const kernelTodo = useUpdateBadges().todos.agents;
  /** The bulk kernel update's confirmation is open. */
  const [kernelConfirmOpen, setKernelConfirmOpen] = useState(false);
  const [kernelRunning, setKernelRunning] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  /** The header's "Import agent" dialog. */
  const [importOpen, setImportOpen] = useState(false);
  /** The card whose export icon opened the export dialog. */
  const [exporting, setExporting] = useState<PlacedAgent | null>(null);
  /** The "Create with AI" dialog, a separate surface from the form above: neither path is a step of the other. */
  const [aiOpen, setAiOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /**
   * Plugin library for the create dialog's picker, flattened out of its groups: the picker is a
   * flat searchable list (the same panel the composer uses), so the grouping the library page
   * renders carries no meaning here. `null` until a fetch succeeds.
   */
  const [library, setLibrary] = useState<PluginPickItem[] | null>(null);
  const [libraryError, setLibraryError] = useState<ReactNode>(null);
  /** In-flight guard for that fetch (StrictMode runs the effect twice), released on failure so reopening retries. */
  const libraryPending = useRef(false);
  /** Open the create dialog. Its form mounts with it, so every opening starts empty. */
  const openCreate = () => setCreateOpen(true);

  // The library is fetched the first time the dialog opens, not on page load: the list itself
  // never needs it, and a failure here must not keep the dialog from creating a plain Agent —
  // the picker then offers nothing and the field states the error in place of its hint.
  useEffect(() => {
    if (!createOpen || library !== null || libraryPending.current) return;
    libraryPending.current = true;
    setLibraryError(null);
    // This server's library: the dialog's default location. A machine picked there reads its own.
    api
      .getPluginLibrary(null)
      .then((res) => setLibrary(pluginPickItems(res.groups.flatMap((g) => g.plugins))))
      .catch((e: unknown) => {
        // Leave `library` unset and release the guard, so the next open tries again.
        libraryPending.current = false;
        setLibraryError(failureNode(e, { what: "the plugin library could not be read" }));
      });
  }, [createOpen, library]);

  // Cross-page create intent (the sidebar's mode-dependent "new" button navigates here
  // with { create: true } route state — the chat draft's route-state idiom): open the
  // existing create dialog once, then strip the state so a refresh or back-nav doesn't
  // reopen it. That button names no path, so it opens the form; the AI path is one click
  // away on the header the dialog sits over.
  const location = useLocation();
  const createIntent = (location.state as { create?: boolean } | null)?.create === true;
  useEffect(() => {
    if (!createIntent) return;
    openCreate();
    navigate(location.pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createIntent]);
  /** Agent pending delete confirmation (null = none), with the machine it is deleted on. */
  const [deleting, setDeleting] = useState<{
    agentId: string;
    name: string;
    machine: { machineId: string; label: string } | null;
  } | null>(null);
  const [deleteError, setDeleteError] = useState<ReactNode>(null);

  const projectId = currentProject?.projectId;
  /** Each installed machine's own Agents, mixed into this server's list (lib/machine-agent-lists.ts). */
  const { lists: machineLists, reload: reloadMachine } = useMachineAgents(projectId ?? null);

  /**
   * The dialog created an Agent: close it, and land on the new Agent's settings — on the machine
   * it was created on, whose list is read again for its card.
   */
  const onCreated = async (createdId: string, machineId: string | null) => {
    setCreateOpen(false);
    if (machineId !== null) {
      reloadMachine(machineId);
      navigate(agentSettingsPath(createdId, machineId));
      return;
    }
    await reloadAgents();
    setCurrentAgentId(createdId);
    navigate(agentSettingsPath(createdId, null));
  };

  /**
   * "New Chat": enters draft state (same as sidebar group header) — the Session is only
   * actually created when the first message is sent. agentId travels via route state: when the
   * draft view restores from cache it prefers the cached agentId, but the route state explicitly
   * overrides it, ensuring that clicking "New Chat" on a given card always lands on that Agent
   * rather than the previous one from the cache.
   */
  const newChat = (agentId: string, machineId: string | null = null) => {
    // Typed-but-unsent draft text becomes a parked draft conversation first, and every field
    // but the Agent starts on the Project's new-chat defaults (new-chat.ts).
    if (user && projectId) prepareNewChatDraft(user.userId, projectId);
    // The current Agent is one of THIS server's. An id that only a machine has matches none of
    // them, and the chat page renders nothing — the draft included — until there is a current
    // Agent, so naming one here left a placeholder that never resolved. The draft takes a
    // machine's Agent from the route state below, and validates it against that machine's list.
    if (machineId === null) setCurrentAgentId(agentId);
    navigate(`/chat/${DRAFT_SESSION_ID}`, {
      // An Agent that lives on a machine runs there: the draft is handed that machine with an
      // empty Workspace, which is the temporary workspace ON it. The draft applies a machine
      // only together with a path, since a machine without one would send the Session to a
      // machine the chosen path is not on.
      state: machineId === null ? { agentId } : { agentId, workspace: "", machineId },
    });
  };

  /** Header search, over name, id, description and an employee's organizations and titles. */
  const searching = query.trim() !== "";
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (a: AgentSummary) =>
      needle === "" ||
      [
        agentDisplayName(a),
        a.agentId,
        a.description ?? "",
        ...employmentsOf(a).flatMap((e) => [e.orgName, e.title]),
      ].some((field) => field.toLowerCase().includes(needle));
  }, [query]);
  /** Every Agent, this server's and each machine's, in one order; then what the search leaves. */
  const shownAgents = useMemo(
    () => mixAgents(agents, machineLists).filter((row) => matches(row.agent)),
    [agents, machineLists, matches],
  );
  /**
   * The system Agent, pinned above the list whichever way it is grouped: no author made it and no
   * organization employs it, so it is in no group and no group's count. The rest is the list.
   */
  const systemRows = useMemo(
    () => shownAgents.filter((row) => isSystemAgent(row.agent)),
    [shownAgents],
  );
  const listedAgents = useMemo(
    () => shownAgents.filter((row) => !isSystemAgent(row.agent)),
    [shownAgents],
  );
  /**
   * The list in two sections: the Agents the user works with directly, then the employees of
   * the Project's organizations (agent-employment.ts), a machine's among them. The search box
   * filters both.
   */
  const sections = useMemo(
    () => splitByEmployment(listedAgents, (row) => row.agent),
    [listedAgents],
  );
  /** The same Agents by who made them, for the grouping by author: employees go with their author. */
  const authorGroups = useMemo(
    () => groupByAuthor(listedAgents, (row) => row.agent),
    [listedAgents],
  );

  /**
   * Stat icon click: same navigation as the "Settings" button plus `?tab=` so the settings
   * page lands directly on the matching tab — the Skill, hook package and workbench counts on
   * the Plugins tab's sub-page that lists them.
   */
  const openSettingsTab = (
    agentId: string,
    tab:
      | "overview"
      | "tools"
      | "vault"
      | "schedules"
      | "plugins"
      | "skills"
      | "hooks"
      | "workbenches"
      | "memory",
    machineId: string | null = null,
  ) => {
    // The current Agent is one of THIS server's: a machine's Agent never becomes it.
    if (machineId === null) setCurrentAgentId(agentId);
    navigate(agentSettingsPath(agentId, machineId, tab));
  };

  /** Where a click on a card's body goes: the page its "Settings" button opens. */
  const openSettings = (agentId: string, machineId: string | null = null) => {
    if (machineId === null) setCurrentAgentId(agentId);
    navigate(agentSettingsPath(agentId, machineId));
  };

  const doDelete = async () => {
    if (!projectId || !deleting) return;
    const machineId = deleting.machine?.machineId ?? null;
    setBusy(true);
    setDeleteError(null);
    try {
      const answer = await api.deleteAgent(projectId, deleting.agentId, machineId);
      setDeleting(null);
      // The Agent is gone from every list already; its files go in the background, on a card
      // that shows once that takes a while (an older server answered after removing them).
      if (answer !== undefined) {
        void followAgentDeletion({
          projectId,
          machineId,
          name: deleting.name,
          deletion: answer.deletion,
        });
      }
      if (machineId !== null) reloadMachine(machineId);
      else await reloadAgents();
    } catch (e) {
      setDeleteError(failureNode(e, { what: "an Agent could not be deleted" }));
      // Hired since the list was read: re-read it, so the card moves to the employees and its
      // delete button turns off.
      if (e instanceof ApiError && e.code === "agent_employed") {
        if (machineId !== null) reloadMachine(machineId);
        else void reloadAgents().catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  };

  /**
   * The notice's bulk action: run the kernel update on every Agent behind the current defaults
   * generation. The per-Agent update on the settings overview is untouched and stays the way to
   * take just one — which is what makes dismissing this notice safe, since nothing it silences
   * becomes unreachable.
   *
   * `Promise.allSettled` with a named partial failure, the shape the Skills page's bulk update
   * uses: a smart merge that lands on three Agents and fails on two must say WHICH two, or the
   * user is left re-checking every card by hand.
   */
  const runKernelUpdates = async (targets: readonly string[]) => {
    if (!projectId || targets.length === 0) return;
    setKernelRunning(true);
    const labels = targets.map((agentId) => {
      const agent = agents.find((a) => a.agentId === agentId);
      return agent ? agentDisplayName(agent) : agentId;
    });
    // The notice counts this server's Agents only; a machine's Agent is updated from its own
    // settings page.
    const results = await Promise.allSettled(
      targets.map((agentId) => api.kernelUpdateAgentConfig(projectId, agentId, null)),
    );
    const outcome = bulkOutcome(labels, results);
    if (outcome.allOk) toastSuccess(S.todo.bulkDone(outcome.ok));
    else {
      const failure = firstFailure(results);
      toastApiError(failure, {
        text: `${S.todo.bulkPartial(outcome.ok, failedList(outcome.failed, S.todo.listSeparator))} — ${apiErrorText(failure)}`,
      });
    }
    // The gate reads `AgentSummary.kernelOutdated` off the Project's Agent list, so the dot only
    // goes down once that list is re-read. Runs after a partial failure too — some Agent moved.
    // Guarded, because `reloadAgents` rejects on a failed list read and the busy flag disables
    // every control on this page, the dialog's Cancel included: a reload that failed after the
    // writes landed would otherwise leave the page frozen with nothing saying why.
    try {
      await reloadAgents();
    } catch (e) {
      toastApiError(e);
    } finally {
      setKernelRunning(false);
      setKernelConfirmOpen(false);
    }
  };

  /**
   * One Agent's card: the same band for every Agent. `on` is the machine's list for a machine's
   * Agent — every control then acts on that machine, and while the machine cannot be reached the
   * card is greyed and inert, its controls disabled with the reason — and null for this server's.
   */
  const renderCard = ({ agent: a, on }: PlacedAgent) => {
    const builtin = isBuiltinAgent(a);
    // The system Agent holds no conversation and no data of its own to export: its card keeps
    // only its settings, and its words come from the dictionary.
    const system = isSystemAgent(a);
    const pluginCount =
      "pluginCount" in a && typeof a.pluginCount === "number" ? a.pluginCount : undefined;
    const machineId = on?.machine.machineId ?? null;
    /** Whether the server holding the Agent can be acted on right now (this one always can). */
    const reachable = on === null || on.live;
    /**
     * Why a control is off on a machine's card that is not live: the machine's reason, or — it is
     * connected and its first answer in this page load is awaited — that it is being read.
     */
    const offReason =
      on === null || on.live ? null : (on.reason ?? S.agent.readingMachineAgents(on.machine.label));
    /** The lifted plug: the machine is out of reach or failed to answer — not while it is read. */
    const outOfReach = on !== null && !on.live && on.reason !== null;
    // An organization's employee: its delete waits for it to leave (the server refuses
    // with 409 agent_employed), and the card says where it works.
    const employments = employmentsOf(a);
    const employedTitle =
      employments.length === 0 ? null : S.agent.employedUndeletable(employments);
    /**
     * Why the controls are off, read out after their names. A description attribute rather than
     * a sentence on the page: the card's text does not change when the machine answers.
     */
    const offProps = offReason !== null ? { "aria-description": offReason } : {};
    const stats: ReadonlyArray<
      readonly [
        "tools" | "plugins" | "skills" | "hooks" | "workbenches" | "memory" | "vault" | "schedules",
        LucideIcon,
        number | string,
        string,
      ]
    > = [
      ["tools", WrenchIcon, a.toolCount, S.agent.toolCount(a.toolCount)],
      [
        "plugins",
        PuzzleIcon,
        pluginCount ?? "—",
        pluginCount === undefined ? S.agent.pluginCountUnknown : S.plugins.pluginCount(pluginCount),
      ],
      ["skills", BookOpenIcon, a.skillCount, S.skills.skillCount(a.skillCount)],
      ["hooks", FishingHookIcon, a.hookCount, S.hooks.hookCount(a.hookCount)],
      [
        "workbenches",
        AnvilIcon,
        a.workbenchCount ?? 0,
        S.workbenches.count(a.workbenchCount ?? 0),
      ],
      ["memory", BrainIcon, a.memoryCount, S.agent.memoryCount(a.memoryCount)],
      ["vault", KeyRoundIcon, a.vaultKeyCount, S.agent.vaultKeyCount(a.vaultKeyCount)],
      ["schedules", AlarmClockIcon, a.scheduleCount, S.agent.scheduleCount(a.scheduleCount)],
    ];
    /** One count: a link to the settings tab that lists what it counts, or plain while off. */
    const stat = (
      key: string,
      Icon: LucideIcon,
      count: number | string,
      label: string,
      to: string,
      onFollow: () => void,
    ) => {
      const body = (
        <>
          <Icon aria-hidden className="size-3.5" />
          <span aria-hidden>{count}</span>
          <span className="sr-only">{label}</span>
        </>
      );
      return (
        <Tip key={key} label={label}>
          {reachable ? (
            <Link
              to={to}
              aria-label={label}
              onClick={onFollow}
              className="inline-flex items-center gap-1 rounded-sm tabular-nums outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {body}
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 tabular-nums">{body}</span>
          )}
        </Tip>
      );
    };
    const follow = () => {
      if (machineId === null) setCurrentAgentId(a.agentId);
    };
    const deletable = !builtin && reachable && employedTitle === null;
    return (
      <AgentCard
        key={agentKey(machineId, a.agentId)}
        onOpen={reachable ? () => openSettings(a.agentId, machineId) : null}
        dimmed={!reachable}
      >
        <ItemMedia>
          <AgentMark
            id={a.agentId}
            name={agentDisplayName(a)}
            src={avatarSrc(a.agentId, machineId)}
          />
        </ItemMedia>
        <ItemContent className="min-w-[min(100%,16rem)] gap-1">
          <ItemTitle className="gap-2">
            <AgentNameLink
              agentId={a.agentId}
              name={agentDisplayName(a)}
              machineId={machineId}
              onFollow={!reachable ? null : machineId === null ? follow : () => {}}
            />
            {system ? (
              <Tip label={S.agent.systemTagHint}>
                <Badge variant="secondary">{S.agent.systemTag}</Badge>
              </Tip>
            ) : null}
            {/* Behind the defaults: the state in words, opening the overview where the update
                action lives. Not on a card that cannot open it. */}
            {a.kernelOutdated && reachable && !system && (
              <Badge
                variant="info"
                render={<Link to={agentSettingsPath(a.agentId, machineId, "overview")} onClick={follow} />}
              >
                {S.agent.kernelUpdateNeeded}
              </Badge>
            )}
          </ItemTitle>
          <MetaLine className="font-mono text-xs">
            <MetaLineItem>{a.agentId}</MetaLineItem>
            {!system && <MetaLineItem>v{a.version}</MetaLineItem>}
            {/* The machine the Agent lives on, as a machine's Workspace group writes it. A
                machine out of reach adds the lifted plug, its reason in the hint and its name. */}
            {on !== null && (
              <MetaLineItem>
                <Tip label={S.agent.onMachineHint(on.machine.label)}>
                  <span>{S.chat.machineTag(on.machine.label)}</span>
                </Tip>
              </MetaLineItem>
            )}
            {(a.apiEnabled || (outOfReach && offReason !== null)) && (
              <MetaLineItem className="gap-1.5">
                <AgentApiMark enabled={a.apiEnabled} />
                {outOfReach && offReason !== null && (
                  <Tip label={offReason}>
                    <span
                      role="img"
                      aria-label={offReason}
                      className="inline-flex text-warning"
                    >
                      <UnplugIcon aria-hidden className="size-3.5" />
                    </span>
                  </Tip>
                )}
              </MetaLineItem>
            )}
          </MetaLine>
          <ItemDescription className="line-clamp-1 min-h-5">
            {system ? S.agent.systemDescription : (a.description ?? "")}
          </ItemDescription>
          {/* An employee's organizations, one line each: `<organization> · <title>`. */}
          {employments.map((e) => (
            <p
              key={e.orgId}
              className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground"
            >
              <Building2Icon aria-hidden className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{S.agent.employmentLine(e.orgName, e.title)}</span>
            </p>
          ))}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {!system && (
              <Tip label={S.agent.sessionCount(a.sessionCount)}>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <MessagesSquareIcon aria-hidden className="size-3.5" />
                  <span aria-hidden>{a.sessionCount}</span>
                  <span className="sr-only">{S.agent.sessionCount(a.sessionCount)}</span>
                </span>
              </Tip>
            )}
            {stats
              .filter(([tab]) => !system || tab === "skills" || tab === "plugins")
              .map(([tab, Icon, count, label]) =>
                stat(tab, Icon, count, label, agentSettingsPath(a.agentId, machineId, tab), follow),
              )}
            {system
              ? stat(
                  "apps",
                  LayoutGridIcon,
                  systemAppCount,
                  S.agent.systemAppCount(systemAppCount),
                  agentSettingsPath(a.agentId, machineId, "workbenches"),
                  follow,
                )
              : (
                  <Tip
                    label={`${S.agent.updatedAt} ${a.updatedAt ? formatDateTime(a.updatedAt) : "—"}`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <ClockIcon aria-hidden className="size-3.5" />
                      {a.updatedAt ? formatRelativeDays(a.updatedAt, locale) : "—"}
                    </span>
                  </Tip>
                )}
          </div>
        </ItemContent>

        {/* Session activity over the last days; none on the system Agent, which never holds a
            conversation. Left out on a phone, giving the room to the text and the actions. */}
        {!system && (
          <ActivityLine
            values={a.sessionActivity}
            label={S.agent.activity(a.sessionActivity.length || 30)}
          />
        )}

        <ItemActions className="max-sm:w-full max-sm:justify-end">
          {!system && (
            <Tip label={offReason} wrap={offReason !== null}>
              <Button
                variant="outline"
                size="sm"
                disabled={!reachable}
                {...offProps}
                onClick={() => newChat(a.agentId, machineId)}
              >
                <PlusIcon aria-hidden />
                {S.chat.newSessionMenu}
              </Button>
            </Tip>
          )}
          {/* The Agent's other actions in one menu: its settings, usage, export and delete. */}
          <DropdownMenu>
            <Tip label={offReason ?? S.agent.actionsFor(agentDisplayName(a))} wrap={!reachable}>
              <DropdownMenuTrigger
                disabled={!reachable}
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={S.agent.actionsFor(agentDisplayName(a))}
                    {...offProps}
                  />
                }
              >
                <EllipsisIcon aria-hidden />
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem onClick={() => openSettings(a.agentId, machineId)}>
                <SettingsIcon aria-hidden />
                {S.common.settings}
              </DropdownMenuItem>
              {!system && (
                <DropdownMenuItem
                  disabled={machineId !== null}
                  onClick={() => navigate(`/usage?agentId=${encodeURIComponent(a.agentId)}`)}
                >
                  <ChartColumnIcon aria-hidden />
                  <span className="flex flex-col">
                    {S.nav.usage}
                    {machineId !== null && (
                      <span className="text-xs text-muted-foreground">
                        {S.agent.usageThisServerOnly}
                      </span>
                    )}
                  </span>
                </DropdownMenuItem>
              )}
              {!system && (
                <DropdownMenuItem onClick={() => setExporting({ agent: a, on })}>
                  <DownloadIcon aria-hidden />
                  {S.agent.exportAgent}
                </DropdownMenuItem>
              )}
              {(
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={!deletable}
                    onClick={() =>
                      setDeleting({
                        agentId: a.agentId,
                        name: agentDisplayName(a),
                        machine:
                          on === null
                            ? null
                            : { machineId: on.machine.machineId, label: on.machine.label },
                      })
                    }
                  >
                    <Trash2Icon aria-hidden />
                    <span className="flex flex-col">
                      {S.agent.deleteAgent}
                      {/* Why it is off: a built-in Agent, or an employee who must leave first. */}
                      {(builtin || employedTitle !== null) && (
                        <span className="text-xs text-muted-foreground">
                          {builtin ? S.agent.builtinUndeletable : employedTitle}
                        </span>
                      )}
                    </span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </ItemActions>
      </AgentCard>
    );
  };

  /** Agents as one list: rows parted by a rule, in a frame unless a section already draws one. */
  const list = (rows: readonly PlacedAgent[], framed = true) =>
    rows.length === 0 ? null : (
      <ItemGroup className={cn(framed && "rounded-xl border", "overflow-hidden")}>
        {rows.map((row, i) => (
          <Fragment key={agentKey(row.on?.machine.machineId ?? null, row.agent.agentId)}>
            {i > 0 && <ItemSeparator />}
            {renderCard(row)}
          </Fragment>
        ))}
      </ItemGroup>
    );

  /**
   * Until the Project has an agent of its own, the list ends in the AI path's call to action: the
   * built-in default is not one the user set up. Hidden while searching (the list itself is being
   * filtered).
   */
  const firstAgentCall = !searching && agents.every(isBuiltinAgent) && (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyTitle>{S.agent.firstAgentTitle}</EmptyTitle>
        <EmptyDescription>{S.agent.firstAgentDesc}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <AiCreateButtons size="sm" onAi={() => setAiOpen(true)} onManual={openCreate} />
      </EmptyContent>
    </Empty>
  );

  return (
    <PageColumn width="lg">
      {/* The title row and the notices under it share one header block, so the gap below it (to
          the list) is the same whether or not a notice is showing. Search, the grouping and the
          create pair sit at the end of the title row: on a narrow screen they wrap onto their own
          line and the box shrinks with it. */}
      <div className="flex flex-col gap-3">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{S.agent.listTitle}</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions className="gap-2">
            {/* The search box and the grouping select share a line on a phone, the box taking
                what the select leaves; the Plugins page header has the same pair. */}
            <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto">
              <SearchInput
                className="min-w-0 flex-1 sm:w-56 sm:flex-none"
                value={query}
                onValueChange={setQuery}
                placeholder={S.agent.searchPlaceholder}
                aria-label={S.agent.searchPlaceholder}
              />
              <Select
                items={AGENT_GROUP_BYS.map((by) => ({ value: by, label: S.agent.groupBy[by] }))}
                value={groupBy}
                onValueChange={(next) => {
                  if (next !== null) chooseGroupBy(next as AgentGroupBy);
                }}
              >
                <SelectTrigger aria-label={S.agent.groupByLabel} className="w-40 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AGENT_GROUP_BYS.map((by) => (
                    <SelectItem key={by} value={by}>
                      {S.agent.groupBy[by]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <AiCreateButtons size="md" onAi={() => setAiOpen(true)} onManual={openCreate} />
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <UploadIcon aria-hidden />
              {S.agent.importAgent}
            </Button>
          </PageHeaderActions>
        </PageHeader>
        {/* An Agent's kernel is never NEW — the Agent exists and its config is behind the
            defaults generation — so the line states the upgradable count alone. The per-card
            capsule below and the per-Agent update in settings are untouched. */}
        {heldSystemId !== null && (
          <Alert variant="warning">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle className="font-normal">
              {S.agent.systemIdHeld(agentDisplayName(heldSystemId))}
            </AlertTitle>
          </Alert>
        )}
        {/* An Agent's kernel is never NEW — the Agent exists and its config is behind the
            defaults generation — so the line states the upgradable count alone. */}
        {kernelTodo && (
          <Alert variant="info">
            <RefreshCwIcon aria-hidden />
            <AlertTitle className="font-normal">
              {S.todo.changesUpgradable(noticeCounts(kernelTodo).updated)}
            </AlertTitle>
            <AlertAction className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={kernelRunning}
                onClick={() => setKernelConfirmOpen(true)}
              >
                {kernelRunning && <Spinner />}
                {S.todo.updateNow}
              </Button>
              <IconAction
                icon={XIcon}
                label={S.todo.dismiss}
                size="icon-sm"
                disabled={kernelRunning}
                onClick={() => dismissTodo(projectId ?? null, "agents", kernelTodo.signature)}
              />
            </AlertAction>
          </Alert>
        )}
      </div>

      {agentsLoading ? (
        /* The list's own shape while it is read: rows of an avatar and three lines. */
        <Loading className="gap-0 overflow-hidden rounded-xl border">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-b p-4 last:border-b-0">
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-3 w-48" />
              </div>
              <Skeleton className="h-8 w-24" />
            </div>
          ))}
        </Loading>
      ) : shownAgents.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{query.trim() === "" ? S.common.none : S.agent.searchEmpty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : groupBy === "author" ? (
        /* One collapsible section per author, the Plugins page's grouping: a search opens every
           section it leaves, since a match folded away would read as a missing one. */
        <div className="flex flex-col gap-3">
          {list(systemRows)}
          {authorGroups.map(({ author, items }) => (
            <FoldSection
              key={author}
              title={S.agent.authorGroups[author]}
              meta={S.agent.agentCount(items.length)}
              open={searching || !folded.has(author)}
              onOpenChange={() => toggleFold(author)}
            >
              {list(items)}
            </FoldSection>
          ))}
          {firstAgentCall}
        </div>
      ) : (
        /* One list; the organizations' employees follow in a section of their own, shown only
           when there is one to list. */
        <>
          <div className="flex flex-col gap-3">
            {list([...systemRows, ...sections.agents])}
            {firstAgentCall}
          </div>
          {sections.employees.length > 0 && (
            <Section>
              <SectionHeader>
                <SectionTitle>
                  {S.agent.employeesSection}
                  <span className="font-normal text-muted-foreground tabular-nums">
                    {sections.employees.length}
                  </span>
                  <InfoPopover subject={S.agent.employeesSection}>
                    {S.agent.employeesSectionInfo}
                  </InfoPopover>
                </SectionTitle>
              </SectionHeader>
              <SectionContent>{list(sections.employees)}</SectionContent>
            </Section>
          )}
        </>
      )}

      <CreateAgentDialog
        open={createOpen}
        projectId={projectId ?? null}
        library={library}
        libraryError={libraryError}
        machines={machineLists
          .filter((list) => list.machine.link === "connected")
          .map((list) => ({ value: list.machine.machineId, label: list.machine.label }))}
        onClose={() => setCreateOpen(false)}
        onImport={() => {
          setCreateOpen(false);
          setImportOpen(true);
        }}
        onCreated={onCreated}
      />

      {projectId && importOpen && (
        <AgentImportDialog
          projectId={projectId}
          machineId={null}
          onClose={() => setImportOpen(false)}
        />
      )}
      {projectId && exporting !== null && (
        <AgentExportDialog
          projectId={projectId}
          agentId={exporting.agent.agentId}
          agentName={agentDisplayName(exporting.agent)}
          machineId={exporting.on?.machine.machineId ?? null}
          onClose={() => setExporting(null)}
        />
      )}

      {/* The AI path, its own dialog rather than a mode of the form above: the draft plus the
          fixed tail lands in a new conversation with the Project's default agent, which runs the
          agent-initialization skill. The list reloads on every mount, so the new agent's card is
          there when the page is next visited. */}
      <AiCreateModal
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        title={S.agent.aiCreateTitle}
        intro={S.agent.aiCreateIntro}
        placeholder={S.agent.aiCreatePlaceholder}
        examples={S.agent.aiExamples}
        tail={S.agent.aiCreateTail}
        agents={agents}
      />

      {/* Bulk kernel update confirmation: the per-Agent confirm's own wording, with the list
          naming every Agent the batch would write to. */}
      <ConfirmDialog
        open={kernelTodo !== undefined && kernelConfirmOpen}
        title={S.todo.agentsConfirmTitle(kernelTodo?.count ?? 0)}
        tone="primary"
        icon={RefreshCwIcon}
        confirmLabel={S.agent.kernelUpdateAction}
        busy={kernelRunning}
        onClose={() => setKernelConfirmOpen(false)}
        onConfirm={() => {
          if (kernelTodo) void runKernelUpdates(kernelTodo.items);
        }}
      >
        <div className="flex flex-col gap-3">
          <p>{S.agent.kernelUpdateConfirmBody}</p>
          <p>{S.todo.willTouch}</p>
          <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border text-foreground">
            {(kernelTodo?.items ?? []).map((id) => {
              const agent = agents.find((a) => a.agentId === id);
              return (
                <li key={id} className="px-3 py-1.5 text-sm">
                  {agent ? agentDisplayName(agent) : id}
                </li>
              );
            })}
          </ul>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={deleting !== null}
        title={S.agent.deleteAgent}
        busy={busy}
        onClose={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
        onConfirm={() => void doDelete()}
        confirmLabel={S.common.delete}
      >
        <p>
          {deleting === null
            ? ""
            : deleting.machine === null
              ? S.agent.deleteConfirm(deleting.name)
              : S.agent.deleteConfirmOnMachine(deleting.name, deleting.machine.label)}
        </p>
        {deleteError && <p className="mt-2 text-destructive">{deleteError}</p>}
      </ConfirmDialog>
    </PageColumn>
  );
}
