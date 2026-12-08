/**
 * The session runtime's port: the member set the http routes consume from the server's
 * session runtime — models.ts invalidates a Project's runtimes after a models/credentials
 * change; agents.ts reads an Agent's running-session count. Declared here so a domain
 * library that exports its own `@Module()` can type its nodes' `@Use()` fields against
 * this port instead of reaching into the server; the server's SessionManager is the live
 * object behind it and carries both members.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";

/** The session runtime the server boots, as its http consumers see it. */
@Interface()
export abstract class SessionRuntime {
  /** Number of Sessions for this Agent that are currently running / compacting. */
  abstract activeCountForAgent(projectId: string, agentId: string): number;
  /**
   * After a Project's models/credentials change: invalidate every cached runtime in this
   * Project, so the next Task re-resumes with the new api_key / base_url. A Task already
   * in flight is neither aborted nor hot-swapped: it keeps the values it started with,
   * and its entry is rebuilt on the first access after it returns to idle.
   */
  abstract invalidateProjectRuntimes(projectId: string): void;
}
