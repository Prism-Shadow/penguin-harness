/**
 * The Agents page: every Agent of the Project, to open, start a chat with, export or delete, and
 * the ways to a new one. This server's Agents and each machine's stand in one order (lib/machine-
 * agent-lists.ts `mixAgents`); a machine's copy of an Agent already listed is a line under it.
 *
 * Grouped by who made each Agent unless the reader picks no grouping, a choice this browser
 * remembers (agent-groups.ts); without it the organizations' employees follow in a section.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useLocation, useNavigate } from "react-router";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type { AgentAuthor } from "@prismshadow/penguin-library-plugin/types";
import {
  Alert,
  AlertTitle,
  CreateMenu,
  ItemGroup,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PageFrame,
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
  InfoPopover,
} from "@prismshadow/penguin-kit";
import { TriangleAlertIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useDocumentTitle,
  useAuth,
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
  failureNode,
  ListFailedAlert,
  MENU_KEY,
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
import { CreateAgentDialog } from "./create-agent-dialog";
import { useAgentDelete } from "./agent-delete";
import { AgentRow } from "./agent-row";
import { useKernelUpdates } from "./kernel-notice";
import { AgentExportDialog } from "./agent-export-dialog";
import { AgentImportDialog } from "./agent-import-dialog";
import type { PluginPickItem } from "./create-agent-dialog";
import { Loading } from "./kit-parts";
import { FoldSection } from "./part-row";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

export function AgentsPage() {
  const navigate = useNavigate();
  useDocumentTitle(S.nav.agents);
  const { user } = useAuth();
  const { currentProject, agents, agentsLoading, agentsFailure, reloadAgents, setCurrentAgentId } =
    useProject();
  /** An Agent of the user's holds the system Agent's id, and only its owner can move it. */
  const heldSystemId =
    currentProject?.role === "owner" ? (agents.find(holdsSystemAgentId) ?? null) : null;
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<AgentGroupBy>(() => initialAgentsGroupBy());
  const [folded, setFolded] = useState<ReadonlySet<AgentAuthor>>(() => initialFoldedAuthors());
  const toggleFold = (author: AgentAuthor) =>
    setFolded((prev) => {
      const next = new Set(prev);
      if (next.has(author)) next.delete(author);
      else next.add(author);
      storeFoldedAuthors(next);
      return next;
    });
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState<PlacedAgent | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  /** This server's plugins, for the create dialog's picker; null until they are read. */
  const [library, setLibrary] = useState<PluginPickItem[] | null>(null);
  const [libraryError, setLibraryError] = useState<ReactNode>(null);
  const libraryPending = useRef(false);
  const openCreate = () => setCreateOpen(true);

  // Read as the dialog first opens. A failure leaves the dialog able to create a plain Agent.
  useEffect(() => {
    if (!createOpen || library !== null || libraryPending.current) return;
    libraryPending.current = true;
    setLibraryError(null);
    api
      .getPluginLibrary(null)
      .then((res) => setLibrary(res.groups.flatMap((g) => g.plugins)))
      .catch((e: unknown) => {
        // The next opening tries again.
        libraryPending.current = false;
        setLibraryError(failureNode(e, { what: "the plugin library could not be read" }));
      });
  }, [createOpen, library]);

  // The sidebar's "new" button comes here to open the dialog, once: not again on a reload or Back.
  const location = useLocation();
  const createIntent = (location.state as { create?: boolean } | null)?.create === true;
  useEffect(() => {
    if (!createIntent) return;
    openCreate();
    navigate(location.pathname, { replace: true });
  }, [createIntent]);

  const projectId = currentProject?.projectId;
  const { lists: machineLists, reload: reloadMachine } = useMachineAgents(projectId ?? null);
  const kernel = useKernelUpdates();
  const deleting = useAgentDelete(reloadMachine);

  /** Lands on the new Agent's settings, unless the reader has left the dialog (`away`). */
  const onCreated = async (
    createdId: string,
    machineId: string | null,
    _agent: AgentSummary,
    away: boolean,
  ) => {
    if (!away) setCreateOpen(false);
    if (machineId !== null) reloadMachine(machineId);
    else await reloadAgents();
    if (!away) openSettings(createdId, machineId);
  };

  /** A new chat's draft with this Agent: the route state wins over the Agent a cached draft holds. */
  const newChat = (agentId: string, machineId: string | null) => {
    // Text typed and not sent is parked as a draft conversation of its own first.
    if (user && projectId) prepareNewChatDraft(user.userId, projectId);
    // The current Agent is one of this server's: a machine's id would match none of them.
    if (machineId === null) setCurrentAgentId(agentId);
    navigate(`/chat/${DRAFT_SESSION_ID}`, {
      // An empty Workspace is the temporary one on that machine; a machine needs a path with it.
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
  const shownAgents = useMemo(
    () => mixAgents(agents, machineLists).filter((row) => matches(row.agent)),
    [agents, machineLists, matches],
  );
  /** Pinned above the list however it is grouped: nobody made it, so it is in no group or count. */
  const systemRows = useMemo(
    () => shownAgents.filter((row) => isSystemAgent(row.agent)),
    [shownAgents],
  );
  const listedAgents = useMemo(
    () => shownAgents.filter((row) => !isSystemAgent(row.agent)),
    [shownAgents],
  );
  /** The Agents the user works with directly, then the organizations' employees. */
  const sections = useMemo(
    () => splitByEmployment(listedAgents, (row) => row.agent),
    [listedAgents],
  );
  /** How many Agents these rows are: a machine's copy is no other Agent. */
  const agentsIn = (rows: ReadonlyArray<{ agent: AgentSummary }>): number =>
    new Set(rows.map((row) => row.agent.agentId)).size;
  /** The names two Agents share, found by the search or not. */
  const sharedNames = useMemo(() => {
    const ids = new Map<string, Set<string>>();
    for (const { agent } of mixAgents(agents, machineLists)) {
      const name = agentDisplayName(agent);
      ids.set(name, (ids.get(name) ?? new Set()).add(agent.agentId));
    }
    return new Set([...ids].flatMap(([name, of]) => (of.size > 1 ? [name] : [])));
  }, [agents, machineLists]);
  const authorGroups = useMemo(
    () => groupByAuthor(listedAgents, (row) => row.agent),
    [listedAgents],
  );

  const openSettings = (agentId: string, machineId: string | null) => {
    if (machineId === null) setCurrentAgentId(agentId);
    navigate(agentSettingsPath(agentId, machineId));
  };

  /** Rows in one frame; a machine's copy of an Agent already listed goes under that Agent. */
  const list = (rows: readonly PlacedAgent[]) => {
    if (rows.length === 0) return null;
    const groups: { head: PlacedAgent; copies: PlacedAgent[] }[] = [];
    for (const row of rows) {
      const group = groups.find((g) => g.head.agent.agentId === row.agent.agentId);
      if (group !== undefined && row.on !== null) group.copies.push(row);
      else groups.push({ head: row, copies: [] });
    }
    const draw = (row: PlacedAgent, nested: boolean) => (
      <AgentRow
        key={agentKey(row.on?.machine.machineId ?? null, row.agent.agentId)}
        {...row}
        nested={nested}
        twin={sharedNames.has(agentDisplayName(row.agent))}
        onOpen={openSettings}
        onNewChat={newChat}
        onExport={setExporting}
        onDelete={deleting.ask}
      />
    );
    return (
      <ItemGroup variant="outline" className="gap-0 overflow-hidden">
        {groups.map(({ head, copies }) => (
          // One child of the frame, which draws a rule between them.
          <div key={agentKey(head.on?.machine.machineId ?? null, head.agent.agentId)} role="none">
            {draw(head, false)}
            {copies.map((copy) => draw(copy, true))}
          </div>
        ))}
      </ItemGroup>
    );
  };

  /** Until the Project has an Agent the user made; not while a search filters the list. */
  const firstAgentCall = !searching && agents.every(isBuiltinAgent) && (
    <Empty variant="outline">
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
    <PageFrame className="style-penguin">
      {/* The title and the notices are one block: the gap to the list is the same with a notice. */}
      <div className="flex flex-col gap-3">
        <PageHeader>
          {/* The title keeps its own width, so the actions fit beside it in both languages. */}
          <PageHeaderContent className="basis-auto">
            <PageHeaderTitle>{S.agent.listTitle}</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <SearchInput
              size="sm"
              value={query}
              onValueChange={setQuery}
              placeholder={S.agent.searchPlaceholder}
              aria-label={S.agent.searchPlaceholder}
            />
            <Select
              items={AGENT_GROUP_BYS.map((by) => ({ value: by, label: S.agent.groupBy[by] }))}
              value={groupBy}
              onValueChange={(next) => {
                if (next === null) return;
                setGroupBy(next as AgentGroupBy);
                storeAgentsGroupBy(next as AgentGroupBy);
              }}
            >
              <SelectTrigger size="sm" aria-label={S.agent.groupByLabel} className="shrink-0">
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
            <CreateMenu
              label={S.agent.newAgent}
              ways={[
                {
                  key: "ai",
                  title: S.agent.ways.ai,
                  hint: S.agent.ways.aiHint,
                  hotkey: MENU_KEY.withAi,
                  onSelect: () => setAiOpen(true),
                },
                {
                  key: "manual",
                  title: S.agent.ways.manual,
                  hint: S.agent.ways.manualHint,
                  hotkey: MENU_KEY.new,
                  onSelect: openCreate,
                },
                {
                  key: "import",
                  title: S.agent.ways.import,
                  hint: S.agent.ways.importHint,
                  hotkey: MENU_KEY.upload,
                  onSelect: () => setImportOpen(true),
                },
              ]}
            />
          </PageHeaderActions>
        </PageHeader>
        {heldSystemId !== null && (
          <Alert variant="warning">
            <TriangleAlertIcon aria-hidden />
            <AlertTitle className="font-normal">
              {S.agent.systemIdHeld(agentDisplayName(heldSystemId))}
            </AlertTitle>
          </Alert>
        )}
        {kernel.notice}
      </div>

      {/* This server's Agents aren't known: said over whatever a machine's are. */}
      {agentsFailure !== null && (
        <ListFailedAlert
          failure={{
            of: "agents",
            cause: agentsFailure.cause,
            retry: () => reloadAgents().catch(() => undefined),
          }}
        />
      )}

      {agentsLoading ? (
        /* The list's own shape while it is read: rows of an avatar and two lines. */
        <Loading className="gap-0 overflow-hidden rounded-xl border">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-b p-4 last:border-b-0">
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-2/3" />
              </div>
              <Skeleton className="h-8 w-24" />
            </div>
          ))}
        </Loading>
      ) : shownAgents.length === 0 && agentsFailure !== null ? null : shownAgents.length === 0 ? (
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyTitle>{query.trim() === "" ? S.common.none : S.agent.searchEmpty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : groupBy === "author" ? (
        /* A search opens every section it leaves: a match folded away would read as a missing one. */
        <div className="flex flex-col gap-3">
          {list(systemRows)}
          {authorGroups.map(({ author, items }) => (
            <FoldSection
              key={author}
              title={S.agent.authorGroups[author]}
              meta={S.agent.agentCount(agentsIn(items))}
              open={searching || !folded.has(author)}
              onOpenChange={() => toggleFold(author)}
            >
              {list(items)}
            </FoldSection>
          ))}
          {firstAgentCall}
        </div>
      ) : (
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
                    {agentsIn(sections.employees)}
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

      <DialogPresence when={projectId && importOpen ? projectId : null}>
        {(projectId, presence) => (
          <AgentImportDialog
            {...presence}
            projectId={projectId}
            machineId={null}
            onClose={() => setImportOpen(false)}
          />
        )}
      </DialogPresence>
      <DialogPresence when={projectId && exporting !== null ? { projectId, exporting } : null}>
        {({ projectId, exporting }, presence) => (
          <AgentExportDialog
            {...presence}
            projectId={projectId}
            agentId={exporting.agent.agentId}
            agentName={agentDisplayName(exporting.agent)}
            machineId={exporting.on?.machine.machineId ?? null}
            onClose={() => setExporting(null)}
          />
        )}
      </DialogPresence>

      {/* Opens a conversation with the Project's default Agent, which makes the new one. */}
      <AiCreateModal
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        title={S.agent.aiCreateTitle}
        intro={S.agent.aiCreateIntro}
        placeholder={S.agent.aiCreatePlaceholder}
        examples={S.agent.aiExamples}
        tail={S.agent.aiCreateTail}
      />

      {kernel.dialog}
      {deleting.dialog}
    </PageFrame>
  );
}
