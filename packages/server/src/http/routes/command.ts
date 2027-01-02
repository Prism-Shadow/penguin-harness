/**
 * Host commands: the route group moved to the setting domain library
 * (@prismshadow/penguin-library-setting/command-routes, services+routes restack S14). This
 * file keeps the @Component that binds the shell's message port (the platform's own copy is
 * the one that serves: the runtime no longer mounts these routes itself — it publishes the
 * shell's port as `platform.shellFrames`, and a platform too old to take the `/api/command`
 * prefix simply has no host-command route at all) and re-exports the moved shapes for the
 * server's own import paths.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { commandRoutes } from "@prismshadow/penguin-library-setting/command-routes";
import type { Commands } from "../../commands/module.js";
import type { Desktop } from "../../hmr/capabilities.js";

export {
  commandRoutes,
  type CommandRouteDeps,
} from "@prismshadow/penguin-library-setting/command-routes";

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "CommandRoutes.routes",
        prefix: "/api/command",
        auth: "user",
        order: 10,
      },
    ],
  },
})
export class CommandRoutes {
  @Use() private readonly desktop!: Desktop;
  @Use() private readonly commands!: Commands;
  @Bind("CommandRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = commandRoutes({
      shell: () => this.desktop.shell(),
      commands: this.commands,
    });
  }
}
