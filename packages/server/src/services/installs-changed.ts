/**
 * Tells everyone who can see a Project that what one of its Agents has installed changed
 * (`agent_installs_changed`), so that every open window reads it again. Every write of an Agent's
 * plugins, Skills, hook packages and MCP servers through this server says so with this.
 */
import type { ProjectEvents } from "@prismshadow/penguin-library-project";

export function installsChanged(
  events: ProjectEvents,
): (projectId: string, agentId: string) => void {
  return (projectId, agentId) =>
    events.notifyProjectUsers(projectId, { type: "agent_installs_changed", projectId, agentId });
}
