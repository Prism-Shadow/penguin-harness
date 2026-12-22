/**
 * How the Cost Center names an Agent: by its display name, as the rest of the app does. An Agent
 * that is gone, whose usage stays, is named by its id; where two Agents share a name the id joins
 * it, so the filter and the chart never show two identical labels.
 */
export function agentLabeller(
  agents: readonly { agentId: string; name: string }[],
): (agentId: string) => string {
  return (agentId) => {
    const name = agents.find((agent) => agent.agentId === agentId)?.name;
    if (name === undefined) return agentId;
    const shared = agents.filter((agent) => agent.name === name).length > 1;
    return shared && name !== agentId ? `${name} (${agentId})` : name;
  };
}
