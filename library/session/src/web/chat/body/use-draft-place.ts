/**
 * Where a new conversation will run: its folder, the machine that is on, and the Agent, which each
 * machine has its own of. Every one of them is taken from the first that names it: the link the
 * person came by, the kept draft, the Project's new-chat defaults, a fallback of ours. What the
 * person picks here stands.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import type { AgentSummary, ChatDefaultsDto } from "@prismshadow/penguin-server/api";
import {
  S,
  api,
  apiErrorText,
  cachedMachineAgents,
  failureNode,
  isConversationAgent,
  machineLink,
  rememberMachineAgents,
  useMachines,
  useProject,
  type MachineLink,
} from "@prismshadow/penguin-web/internal";

import type { DraftCache } from "../draft-cache";
import { lastSeenDefaults } from "../draft-permission";
import { newChatAgentId } from "../new-chat";

/**
 * Whether what the link says of `field` was applied already. The link's state outlives a reload
 * (history.state), and so must this, or a reload would undo what the person changed since. Where
 * storage is blocked it lasts as long as the page.
 */
function useLinkMark(field: "agentId" | "workspace") {
  const last = useRef<string | null>(null);
  return useMemo(() => {
    const name = `penguin.chatRouteApplied.${field}`;
    return {
      isTaken: (linkKey: string): boolean => {
        try {
          return last.current === linkKey || sessionStorage.getItem(name) === linkKey;
        } catch {
          return false;
        }
      },
      take: (linkKey: string): void => {
        last.current = linkKey;
        try {
          sessionStorage.setItem(name, linkKey);
        } catch {
          // As above.
        }
      },
    };
  }, [field]);
}

/** The Agents of the machine the folder is on, as last seen until it answers. */
function useMachineAgents(projectId: string, machineId: string | null, link: MachineLink | null) {
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  /** Why the list may be empty though the machine is connected. */
  const [failure, setFailure] = useState<ReactNode>(null);
  const [asks, setAsks] = useState(0);
  useEffect(() => {
    if (machineId === null) {
      setAgents([]);
      return;
    }
    setAgents(cachedMachineAgents(projectId, machineId));
    setFailure(null);
    if (link !== "connected") return;
    let cancelled = false;
    api.listAgents(projectId, machineId).then(
      ({ agents }) => {
        rememberMachineAgents(projectId, machineId, agents);
        if (!cancelled) setAgents(agents);
      },
      (err: unknown) => {
        if (cancelled) return;
        const text = S.machines.composer.failed(apiErrorText(err));
        setFailure(failureNode(err, { text, what: "a machine's Agents could not be listed" }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [machineId, projectId, link, asks]);
  return { agents, failure, readAgain: useCallback(() => setAsks((n) => n + 1), []) };
}

export function useDraftPlace(
  projectId: string,
  cached: DraftCache,
  chatDefaults: ChatDefaultsDto | null,
) {
  const location = useLocation();
  const { agents: localAgents, agentsLoading, reloadAgents, setCurrentAgentId } = useProject();
  const link = location.state as {
    projectId?: string;
    agentId?: string;
    workspace?: string;
    machineId?: string;
  } | null;
  // Another Project's Agent or folder says nothing here.
  const named = !link || (link.projectId && link.projectId !== projectId) ? {} : link;

  const [agentId, setAgentId] = useState(cached.agentId ?? null);
  /** The folder's path, "" for a temporary one, and its machine: null for this server. */
  const [workspace, setWorkspace] = useState(cached.workspace ?? "");
  const [machineId, setMachineId] = useState<string | null>(
    // Without its path a machine is nothing: a path alone names another folder on each.
    cached.workspace === undefined ? null : (cached.machineId ?? null),
  );
  /** Until something has named a folder, "" only stands for "not known": it is not kept or sent. */
  const [workspaceKnown, setWorkspaceKnown] = useState(cached.workspace !== undefined);
  const isPicked = useRef(false);
  const placeAt = useCallback((path: string, machine: string | null) => {
    setWorkspace(path);
    setMachineId(machine);
    setWorkspaceKnown(true);
  }, []);
  /** The person's own pick, which the defaults don't change when they come later. */
  const changeWorkspace = useCallback(
    (path: string, machine?: string | null) => {
      isPicked.current = true;
      placeAt(path, machine ?? null);
    },
    [placeAt],
  );

  const machines = useMachines();
  const remoteLink: MachineLink | null =
    machineId === null ? null : machineLink(machines.state, machines.settled, machineId);
  const remote = useMachineAgents(projectId, machineId, remoteLink);
  const agents = useMemo(
    () => (machineId === null ? localAgents : remote.agents).filter(isConversationAgent),
    [machineId, localAgents, remote.agents],
  );

  const agentMark = useLinkMark("agentId");
  useEffect(() => {
    if (agents.length === 0) return;
    const has = (id: string | null) => agents.some((a) => a.agentId === id);
    if (named.agentId && !agentMark.isTaken(location.key)) {
      // The Agent named can be one of the machine named with it, whose list comes a moment later.
      // (A machine without a folder is never gone to.)
      const isThere =
        named.machineId === undefined ||
        named.workspace === undefined ||
        machineId === named.machineId;
      if (!isThere) return;
      agentMark.take(location.key);
      if (has(named.agentId)) return setAgentId(named.agentId);
    }
    if (!has(agentId) && chatDefaults !== null) setAgentId(newChatAgentId(agents, chatDefaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `named` is `location.state`
  }, [agents, agentId, location.key, machineId, chatDefaults, agentMark]);

  const workspaceMark = useLinkMark("workspace");
  useEffect(() => {
    if (named.workspace === undefined || workspaceMark.isTaken(location.key)) return;
    workspaceMark.take(location.key);
    placeAt(named.workspace, named.machineId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `named` is `location.state`
  }, [location.key, placeAt, workspaceMark]);
  const defaultTaken = useRef(false);
  useEffect(() => {
    if (chatDefaults === null || defaultTaken.current) return;
    defaultTaken.current = true;
    const isNamed = named.workspace !== undefined || cached.workspace !== undefined;
    if (chatDefaults.workspace !== undefined && !isNamed && !isPicked.current)
      setWorkspace(chatDefaults.workspace);
    setWorkspaceKnown(true);
  }, [chatDefaults, named.workspace, cached.workspace]);

  // Nothing is asked about an Agent that isn't in the list: a kept id can be of one deleted since.
  const selectedAgent = agents.find((a) => a.agentId === agentId) ?? null;
  const resolvedAgentId = selectedAgent?.agentId ?? null;
  useEffect(() => {
    if (resolvedAgentId && machineId === null) setCurrentAgentId(resolvedAgentId);
  }, [resolvedAgentId, machineId, setCurrentAgentId]);
  // Until the defaults are in, the row shows what the last ones make of this draft, and its words
  // stay as wide.
  const expected = chatDefaults ?? lastSeenDefaults(projectId);
  const expectedAgent =
    expected && agentId === null && !named.agentId
      ? agents.find((a) => a.agentId === newChatAgentId(agents, expected))
      : undefined;

  return {
    agents,
    agentId,
    selectedAgent,
    shownAgent: selectedAgent ?? expectedAgent ?? null,
    selectAgent: (agent: AgentSummary) => {
      setAgentId(agent.agentId);
      setCurrentAgentId(agent.agentId);
    },
    workspace,
    workspaceKnown,
    shownWorkspace:
      workspaceKnown || named.workspace !== undefined ? workspace : (expected?.workspace ?? ""),
    changeWorkspace,
    machineId,
    remoteLink,
    remoteAgentsFailure: remote.failure,
    /** The Project's defaults were changed in this tab: as a new chat would now begin. */
    startOver: (defaults: ChatDefaultsDto) => {
      isPicked.current = false;
      placeAt(defaults.workspace ?? "", null);
      setAgentId(newChatAgentId(agents, defaults));
    },
    /** A message waits for the Agents, and nobody is reading them. */
    readAgentsAgain: () => {
      if (agents.length > 0) return;
      if (machineId !== null) remote.readAgain();
      else if (!agentsLoading) reloadAgents().catch(() => undefined);
    },
  };
}
