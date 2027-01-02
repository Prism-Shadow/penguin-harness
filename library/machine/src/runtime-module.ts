/**
 * Runtime kernel modules for the machines domain: machine identity (`MachineIdentityModule`),
 * the machines service and HTTP/proxy/reconnect bindings (`MachinesModule`), session-forwarding
 * routes (`SessionForwardRoutes`), and workbench manifest forwarding (`machineManifestForward`).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { Bind, Component, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type { Hono } from "hono";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { streamRevocation } from "@prismshadow/penguin-library-auth/stream-revocation";
import type {
  AppInitializerFn,
  Channels,
  Db,
  Paths,
  PushedBuildHost,
  ResourceGroups,
} from "@prismshadow/penguin-library-http/host-ports";
import type { PluginHmr } from "@prismshadow/penguin-library-http/plugin-ports";
import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { PluginMachineId } from "@prismshadow/penguin-library-plugin/ports";
import type { Users } from "@prismshadow/penguin-library-principal";
import type { Access, Projects } from "@prismshadow/penguin-library-project";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { Traces } from "@prismshadow/penguin-library-trace";
import type { LiveStreams } from "@prismshadow/penguin-library-trace/history-stream";
import type { WorkbenchManifestForwarder } from "@prismshadow/penguin-library-workbench/full";
import { MachineAnswers } from "./answer-cache.js";
import { deployPacker, findCheckout } from "./checkout-image.js";
import { MachineEventHub } from "./event-hub.js";
import { machineHistory } from "./history-routes.js";
import { shippedImage } from "./install-server.js";
import { MachinesRepo } from "./machine.js";
import { MachineSockets } from "./machine-sockets.js";
import { forwardToMachine } from "./proxy.js";
import { machinesRoutes } from "./routes.js";
import {
  MachinesService,
  machinesServerProxyRoutes,
  type Machines,
} from "./service.js";
import {
  machineSessionForward,
  sessionForwardRoutes,
  type MachineSessionForward,
} from "./session-forward.js";
import { MachineSocketRelay } from "./socket-relay.js";
import { traceCacheAt } from "./trace-cache.js";
import { SESSION_GROUP, attachSessionRegistry } from "./transport/index.js";

/**
 * Acyclic leaf module exposing this server's persisted machine identity (`PluginMachineId`)
 * backed solely by `Db` (`MachinesRepo`), so `PluginModulesService` can read `ownId()` without
 * depending on `MachinesModule` (which depends on `Auth`, forming a boot cycle through
 * `AuthService -> ProjectService -> PluginModulesService -> MachinesModule -> AuthService`).
 */
@Module({ name: "MachineIdentityModule" })
export class MachineIdentityModule {
  @Use() private readonly db!: Db;
  @Provide() machineId!: PluginMachineId;

  setup() {
    const repo = new MachinesRepo(this.db as unknown as DatabaseSync);
    this.machineId = { ownId: () => repo.ownId() };
  }
}

@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "MachinesModule.routes",
        prefix: "/api/projects/:projectId/machines",
        auth: "user",
        order: 50,
      },
      {
        id: "MachinesModule.server-proxy",
        // The manifest is data: the literal, not proxy.ts's SERVER_PROXY_PREFIX,
        // which the generator reads statically and cannot follow.
        prefix: "/server/",
        auth: "user",
        order: 51,
      },
    ],
    "AppInitializersModule.ready": [{ id: "machines.reconnect" }],
  },
})
export class MachinesModule {
  @Use() private readonly paths!: Paths;
  @Use() private readonly db!: Db;
  @Use() private readonly hmr!: PluginHmr;
  @Use() private readonly pushedBuild!: PushedBuildHost;
  @Use() private readonly access!: Access;
  @Use() private readonly channels!: Channels;
  @Use() private readonly users!: Users;
  @Use() private readonly resourceGroups!: ResourceGroups;
  @Use() private readonly liveStreams!: LiveStreams;
  @Use() private readonly auth!: Auth;
  @Use() private readonly errors!: Errors;
  /** The Trace analysis the hub computes over its copy of a machine's file (history-routes.ts). */
  @Use() private readonly traces?: Traces;
  /** This server's Projects: an analysis is priced here only for a Project it has config for. */
  @Use() private readonly projects?: Projects;
  @Provide() machines!: Machines;
  @Provide() manifestForward!: WorkbenchManifestForwarder;
  /** Session-level requests for a machine's Session, routed by its id (session-forward.ts). */
  @Provide() sessionForward!: MachineSessionForward;
  @Bind("MachinesModule.routes") routes!: Hono<AppEnv>;
  @Bind("MachinesModule.server-proxy") serverProxyRoutes!: Hono<AppEnv>;
  @Bind("machines.reconnect") reconnect!: AppInitializerFn;

  setup({ effect }: ClassCtx) {
    // This machine's own id is minted on the first boot of this data root and stable ever
    // after — every stored reference to this machine, here and on the machines it reaches,
    // points at it. A test that supplies its own service mints none.
    const repo = new MachinesRepo(this.db as unknown as DatabaseSync);
    // The held ssh sessions a predecessor left in the registry are claimed back only when the
    // platform judged their contract this build's; this generation's are registered there too.
    attachSessionRegistry(this.hmr.resources, this.resourceGroups.adoptable(SESSION_GROUP));
    // A server running from a checkout builds the image its installs need (checkout-image.ts);
    // asked of this module's own file, which a packaged program or a pushed platform keeps
    // outside any checkout.
    const checkout = findCheckout(path.dirname(fileURLToPath(import.meta.url)));
    // The machines page and the proxy are admins' alone, so their events are too: told to every
    // admin with GET /api/events open (`peek`, never `get` — a channel opened here would be one
    // nobody listens on). Never throws: it runs in timers and ssh events as well as requests.
    const users = this.users;
    const channels = this.channels;
    const toAdmins = (event: { type: "machines_changed" }) => {
      try {
        for (const user of users.list()) {
          if (user.isAdmin)
            channels.peek(userChannelKey(user.userId))?.publish(event, "server_event");
        }
      } catch {
        // Best effort: a page reads the list again on its next change or visit.
      }
    };
    // The generation's one socket cache and the event hub over it (PRFC-0011): the proxy's
    // streams and the machines' aggregate event stream share both, so the hub holds ONE
    // subscription per machine however many tabs read it.
    // A machine whose server answers HTTP and never the socket's handshake reads as needing a
    // restart on the Machines page: that reading arrives with the list, so its start and its end
    // are told like any other change to it. A dial that finds no socket also asks the service —
    // built next, so the reader is a closure — for one settle.
    let service: MachinesService | null = null;
    const sockets = new MachineSockets((line) => console.log(line), {
      announce: () => toAdmins({ type: "machines_changed" }),
      settle: (machineId) => service?.settleForStream(machineId) ?? null,
      // A socket is alive while its machine's link is: any byte on any connection to it.
      heardAt: (machineId) => service?.links.heardAt(machineId) ?? null,
      rateOf: (machineId) => service?.links.rate(machineId) ?? 0,
    });
    const events = new MachineEventHub(sockets, (line) => console.log(line));
    // The copy of the machines' Trace lines a remote conversation's history is read from
    // (trace-cache.ts): a cache under this data root, kept across generations and restarts.
    // One per directory for the whole process: generations share it (traceCacheAt).
    const historyCache = traceCacheAt(path.join(this.paths.root, "machines", "traces"));
    // The last answer of each machine read the proxy relayed, to revalidate (answer-cache.ts):
    // this generation's, in memory, as the sockets are.
    const answers = new MachineAnswers();
    const machines = new MachinesService(
      this.paths.root,
      repo.ownId(),
      repo,
      {
        ...(checkout === null ? {} : { packCheckout: deployPacker(checkout) }),
        // An installed release installs the image its build shipped, unless it was pushed to.
        shippedImage: shippedImage(),
        readBuild: (root) => this.pushedBuild.readBuild(root),
        writeBuild: (hmrDir, build, at) => this.pushedBuild.writeBuild(hmrDir, build, at),
        socketFact: (machineId) => sockets.fact(machineId),
        announce: () => toAdmins({ type: "machines_changed" }),
        historyCache,
        answers,
      },
      () => this.hmr.assetsDir(),
    );
    service = machines;
    this.machines = machines;
    const { history, sync } = machineHistory({
      cache: historyCache,
      sockets,
      target: (machineId) => machines.proxyTarget(machineId),
      known: (machineId) => machines.knows(machineId),
      accessible: (userId, projectId, machineId) =>
        this.access.accessibleProjectIds(userId).includes(projectId) &&
        machines.usesMachine(projectId, machineId),
      heardAt: (machineId) => machines.links.heardAt(machineId),
      ...(this.traces !== undefined
        ? {
            analyze: (projectId: string, records: readonly AmspRecord[]) =>
              this.traces!.analyzeRecords(projectId, records),
          }
        : {}),
      ...(this.projects !== undefined
        ? { hasProject: (projectId: string) => this.projects!.findById(projectId) !== null }
        : {}),
      log: (line) => console.log(line),
    });
    this.routes = machinesRoutes({ machines, access: this.access, events });
    this.serverProxyRoutes = machinesServerProxyRoutes(machines, {
      sockets,
      events,
      history,
      answers,
      revocation: (c) => ({
        ...streamRevocation(c, c.var.user, { liveStreams: this.liveStreams, auth: this.auth }),
        streams: this.liveStreams,
      }),
    });
    this.manifestForward = machineManifestForward(machines, sockets, events);
    this.sessionForward = machineSessionForward(
      machines,
      { sockets, events, history, answers },
      (line) => console.log(line),
    );
    // A Session deleted on its machine takes the hub's copy of it along (history-routes.ts).
    const untap = events.tap((machineId, data) => history.hear(machineId, data));
    // Machines, in one sweep contributed to `AppInitializersModule.ready` (the boot runs it once
    // the whole tree is up): a push here is a push everywhere, so this App booting hands the
    // same build on to any machine still carrying a different one, and then re-holds every
    // connection the record says was held — the generation before closed what it opened on
    // its way out. Without this, every push and every restart leaves each machine
    // disconnected until someone connects it by hand. Fire-and-forget: a host that is slow
    // to answer must not hold up the App that serves everything else.
    const serviceForStartup = machines;
    this.reconnect = () => {
      void serviceForStartup.start().catch((err: unknown) => {
        this.errors.record({ source: "process", err, code: "machines_reconnect_failed" });
      });
    };
    // Every transient ssh session THIS generation opened closes with it, and every held one is
    // left for the successor, whose start() re-holds each one the record says was held.
    effect(() => {
      untap();
      machines.stop();
      sync.close();
      events.close();
      sockets.close();
    });
  }
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "SessionForwardRoutes.routes",
        // Ahead of every group that serves `/api/sessions` (session-api.sessions, 270).
        prefix: "/api/sessions",
        auth: "user",
        order: 268,
      },
    ],
  },
})
export class SessionForwardRoutes {
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Use() private readonly access!: Access;
  @Use() private readonly sessionForward!: MachineSessionForward;
  @Use() private readonly liveStreams!: LiveStreams;
  @Use() private readonly auth!: Auth;
  @Bind("SessionForwardRoutes.routes") routes!: Hono<AppEnv>;

  setup() {
    this.routes = sessionForwardRoutes({
      sessions: this.sessionsRepo,
      access: this.access,
      forward: this.sessionForward,
      revocation: (c) => ({
        ...streamRevocation(c, c.var.user, { liveStreams: this.liveStreams, auth: this.auth }),
        streams: this.liveStreams,
      }),
    });
  }
}

export function machineManifestForward(
  machines: Machines,
  sockets: MachineSockets,
  events: MachineEventHub,
): WorkbenchManifestForwarder {
  // Forward only the public manifest path, never the browser request or its cookies.
  const relay = new MachineSocketRelay(console.log, { sockets, events });
  return {
    async forwardManifest(projectId, agentId, machineId, id, tabKey) {
      const target = await machines.proxyTarget(machineId).catch(() => null);
      if (target === null) return null;
      const remotePath =
        `/api/projects/${encodeURIComponent(projectId)}` +
        `/agents/${encodeURIComponent(agentId)}` +
        `/workbenches/${encodeURIComponent(id)}` +
        (tabKey === undefined ? "" : `/tabs/${encodeURIComponent(tabKey)}`) +
        "/manifest.webmanifest";
      const request = new Request(`http://localhost${remotePath}`, { method: "GET" });
      return forwardToMachine(request, { machineId, remotePath }, target, relay);
    },
  };
}
