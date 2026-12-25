/**
 * Everyone who can see a Project, told about an event — in ONE place.
 *
 * The audience is the rule ProjectAccess reads to answer "may this user see the Project":
 * the owner plus the members. Subscribers register per user via {@link subscribeUser} (used by
 * `GET /api/events`), so notifications reach only users who actually have a live stream open.
 * The session runtime, the title generator and the sessions route all publish through this,
 * so the audience rule is written once.
 */
import type { Members, ProjectEvents, ProjectUserEventListener, Projects } from "./project.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";

@Component({ name: "ProjectNotifierImpl" })
export class ProjectNotifier implements ProjectEvents {
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  private readonly userListeners = new Map<string, Set<ProjectUserEventListener>>();

  subscribeUser(userId: string, listener: ProjectUserEventListener): () => void {
    let set = this.userListeners.get(userId);
    if (set === undefined) {
      set = new Set();
      this.userListeners.set(userId, set);
    }
    set.add(listener);
    return () => {
      const current = this.userListeners.get(userId);
      if (current === undefined) return;
      current.delete(listener);
      if (current.size === 0) this.userListeners.delete(userId);
    };
  }

  notifyProjectUsers<E extends { type: string }>(projectId: string, event: E): void {
    const ownerUserId = this.projects.findById(projectId)?.ownerUserId;
    if (ownerUserId === undefined) return;
    const audience = new Set([ownerUserId, ...this.members.list(projectId).map((m) => m.userId)]);
    for (const userId of audience) {
      const set = this.userListeners.get(userId);
      if (set === undefined) continue;
      for (const listener of [...set]) {
        try {
          listener(event);
        } catch {
          // Isolate subscriber failures.
        }
      }
    }
  }
}
