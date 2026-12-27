/** The host's parts this module uses that the plugin face does not export, by their shape. */
import { Interface } from "@prismshadow/penguin-core/plugin";

/** Tells everyone who can see a Project. */
@Interface()
export abstract class ProjectEvents {
  abstract notifyProjectUsers(
    projectId: string,
    event: { type: string; sessionId: string; title?: string },
  ): void;
}
