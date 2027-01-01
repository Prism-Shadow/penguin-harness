import type { ClassCtx, Json } from "@prismshadow/penguin-core/kernel";
import type { CommandLaunch } from "@prismshadow/penguin-core";
import { Bind, Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { Config, ResourceGroups } from "@prismshadow/penguin-library-http/host-ports";
import type { PluginHmr } from "@prismshadow/penguin-library-http/plugin-ports";
import type { RemoteTerminals } from "@prismshadow/penguin-library-machine/terminal-relay";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { SessionCategory } from "@prismshadow/penguin-library-session/contract";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { Settings } from "@prismshadow/penguin-library-setting";
import { readResourceLimit } from "@prismshadow/penguin-library-setting/resource-limits";
import { shimNamesDataRoot, terminalCliNotice } from "./cli-notice.js";
import { identityFrom } from "./identity.js";
import { TerminalManager, type Terminals } from "./manager.js";
import { terminalRoutes } from "./routes.js";
import type { TerminalSession } from "./session.js";
import { shellStartupDir } from "./shell-startup.js";

/** Session environment port: the directories placed first on a terminal PATH (`SessionEnv` satisfies this structurally). */
@Interface()
export abstract class TerminalSessionEnv {
  abstract pathPrepend(): string[];
}

/** Session command port: how a Session's own commands start (`Sessions` satisfies this structurally). */
@Interface()
export abstract class TerminalSessionCommands {
  abstract commandLaunch(sessionId: string, cmd: string): Promise<CommandLaunch>;
}

/** Session listing port: whether a Session is archived (`SessionServiceIface` satisfies this structurally). */
@Interface()
export abstract class TerminalSessionListing {
  abstract listingOf(row: SessionRow): Promise<SessionCategory | null>;
}

/** Project access port for session-bound terminal routes (`Access` satisfies this structurally). */
@Interface()
export abstract class TerminalProjectAccess {
  abstract find(
    userId: string,
    projectId: string,
  ):
    | ({ projectId: string; ownerUserId: string; createdAt: string } & {
        role: "owner" | "member";
      })
    | null;
  abstract requireProjectAccess(
    userId: string,
    projectId: string,
  ): { projectId: string; ownerUserId: string; createdAt: string } & { role: "owner" | "member" };
  abstract canAccess(userId: string, projectId: string): boolean;
  abstract requireProjectOwner(
    userId: string,
    projectId: string,
  ): {
    projectId: string;
    ownerUserId: string;
    createdAt: string;
  };
}

/** Host asset-archive unpacker port (`AssetUnpacker` in `RuntimeModule` satisfies this structurally). */
@Interface()
export abstract class TerminalAssetUnpacker {
  abstract unpackAssets(dir: string): string;
}

/** Interactive pty manager and `/api/terminals` control-plane routes over the host capabilities. */
@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "TerminalModule.routes",
        prefix: "/",
        auth: "none",
        order: 0,
      },
    ],
  },
  context: {
    version: 1,
    schema: {
      "terminals?": "string[]",
    },
  },
})
export class TerminalModule {
  @Use() private readonly hmr!: PluginHmr;
  @Use() private readonly assetUnpacker!: TerminalAssetUnpacker;
  @Use() private readonly config!: Config;
  /** The directories every Agent command finds first on PATH; a terminal gets the same. */
  @Use() private readonly sessionEnv!: TerminalSessionEnv;
  @Use() private readonly resourceGroups!: ResourceGroups;
  @Use() private readonly auth!: Auth;
  @Use() private readonly access!: TerminalProjectAccess;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly settings!: Settings;
  @Use() private readonly sessionCommands!: TerminalSessionCommands;
  @Use() private readonly sessionListing!: TerminalSessionListing;
  /** Answers `get` for a pty on a machine (the machines domain terminal relay). */
  @Use() private readonly remote!: RemoteTerminals;
  @Provide() terminals!: Terminals;
  @Bind("TerminalModule.routes") routes!: ReturnType<typeof terminalRoutes>;

  setup({ resources, effect }: ClassCtx, context: Json) {
    const terminals = new TerminalManager(resources, {
      // A pushed bundle node-pty binary lives where the host materialized it.
      assets: () => this.hmr.assetsDir() ?? null,
      unpackAssets: (dir) => this.assetUnpacker.unpackAssets(dir),
      maxOpen: () => readResourceLimit(this.settings, "terminalMaxOpen"),
      beyond: (id) => this.remote.get(id) as unknown as TerminalSession | undefined,
      // `penguin` in a terminal is the one the Agent commands get: this harness own.
      pathFirst: () => {
        const dirs = this.sessionEnv.pathPrepend();
        return dirs.length === 0 ? null : { dirs, startupDir: shellStartupDir(this.config.root) };
      },
      // And the terminal says which one that is on a development instance, or why it is not.
      notice: () => terminalCliNotice(this.config, this.sessionEnv.pathPrepend()),
      // The shell keeps the server data root only where no shim names it for `penguin`.
      inheritDataRoot: () => !shimNamesDataRoot(this.config, this.sessionEnv.pathPrepend()),
    });
    // Shells started before this App existed are still running in the registry: claim
    // them back so a push is invisible to whoever was typing in one — unless their group
    // is doomed, in which case this build cannot speak the contract behind those handles.
    const parked = (context as { terminals?: string[] } | null)?.terminals ?? [];
    terminals.adopt(this.resourceGroups.adoptable("TerminalModule") ? parked : []);
    // Deliberately NOT disposing the terminals at swap: the shells are resources, and
    // outliving a swap is the whole point. Only the reap timers stop with this App.
    effect(() => terminals.quiesce());
    this.terminals = terminals;
    this.routes = terminalRoutes(
      terminals,
      identityFrom(this.auth),
      { access: this.access, sessions: this.sessions },
      {
        launch: (sessionId, command) => this.sessionCommands.commandLaunch(sessionId, command),
        archived: async (row) => (await this.sessionListing.listingOf(row)) === "archived",
      },
    );
  }

  park(): Json {
    return { terminals: this.terminals.handleIds() };
  }
}

export default { modules: [TerminalModule] } satisfies Plugin;
