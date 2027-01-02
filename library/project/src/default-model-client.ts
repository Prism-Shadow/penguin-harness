/**
 * Loads the default model's client before a person needs it.
 *
 * MMSP loads a provider's client, and the SDK it brings, when a client of that type is first
 * built: 20 to 70 ms in which the process does nothing else. A server that has just started has
 * loaded none, and the first message sent to it would wait for one. The start asks for the client
 * of the default Project's default model once the server answers; every other client still loads
 * with the first request that needs it.
 */
import { projectModelClient } from "@prismshadow/penguin-core";
import { Component, Interface, Use } from "@prismshadow/penguin-core/kernel";
import { DEFAULT_PROJECT_ID } from "@prismshadow/penguin-core/runtime-env";
import type { ProjectConfigStore } from "./project.js";

@Interface()
export abstract class DefaultModelClient {
  /** Loads the client of the default Project's default model; sends nothing and never fails. */
  abstract load(): Promise<void>;
}

@Component()
export class DefaultModelClientLoader implements DefaultModelClient {
  @Use() private readonly projectConfig!: ProjectConfigStore;

  async load(): Promise<void> {
    try {
      const config = await this.projectConfig.loadConfig(DEFAULT_PROJECT_ID);
      if (config.default_model === undefined) return;
      projectModelClient({ config, model: config.default_model });
    } catch {
      // A config that cannot be read, a default that is not configured, a model without a key: the
      // first request says so to the person who sends it. A refused key loads the client as well.
    }
  }
}
