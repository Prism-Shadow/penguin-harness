/**
 * One bot on one server: which server has a messaging bot enabled, as a server that connects
 * machines answers it for its Project, and as a machine answers the server that asks.
 *
 * Two standalone apps over separate in-memory stores: the machine (its own Sessions, bindings
 * and admin) and the server that connects it, whose machines port hands out a client to the
 * machine's real accounts route, called with the machine admin's identity the way the server's
 * machines node builds one. A scenario that needs a machine on an older build, or one whose
 * answer fails, adds it beside the first as a literal answer double. Bots are saved and enabled
 * through the binding routes over a bridge that answers and never connects.
 *
 * - Given a bot enabled on a Session of this server, the holders answer names this server and
 *   no Session.
 * - Given a bot enabled on a Session of the machine, the answer names the machine by its alias.
 * - Given that, the machine's accounts route answers its admin with the enabled account only,
 *   with no secret and no Session id, and refuses anyone else.
 * - Given the same bot saved on both servers and enabled on neither, nobody holds it.
 * - Given a bot left enabled on a Session that no longer exists, nobody holds it.
 * - Given a machine this server is not connected to, it is listed as not connected, and this
 *   server's own answer still comes.
 * - Given a machine whose build has no accounts route, it is listed as an older build; given one
 *   whose answer fails (dropped, an error status, not the accounts list), it is listed as failed;
 *   either way the other machine's answer still counts.
 * - Given a member of the Project who is not an admin, the answer is about this server alone and
 *   no machine is asked; someone outside the Project gets 404.
 * - Given a missing or unknown channel, or an empty account id, the answer is 400.
 */
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { MESSAGING_ACCOUNTS_PATH } from "../src/account-holders.js";
import type { FleetMachine } from "../src/account-holders.js";
import { messagingAccountHoldersRoutes, messagingAccountsRoutes } from "../src/account-routes.js";
import type { MessagingMachineApi } from "../src/ports.js";
import { sessionMessagingRoutes } from "../src/routes.js";
import type { MessagingAccountHoldersResponse } from "../src/vocabulary.js";
import {
  errorCode,
  makeStores,
  seedUser,
  sessionRow,
  stubBridge,
  testClient,
  TestIdentities,
} from "./routes-helpers.js";
import type { TestUser } from "./routes-helpers.js";

const PROJECT = "default_project";
/** The machine's own id, and the alias this server reaches it by. */
const MACHINE = "QS7J4YVgSovi-Z2c";
const ALIAS = "box";
const SECRET = "feishu-secret-value-0001";

let seq = 0;
/** A Feishu app id (and a Session id) no earlier scenario used. */
const nextId = (kind: string) => `${kind}_fleet_${String(++seq).padStart(4, "0")}`;
const nextAppId = () => nextId("cli");

/** One side of the scenario: an app, the stores behind it, and the identity that administers it. */
interface Side {
  app: Hono<AppEnv>;
  stores: ReturnType<typeof makeStores>;
  admin: TestUser;
}

/**
 * Builds the machine and the server that connects it, fresh for one scenario: separate stores,
 * the machine's real accounts route answering its admin, and the connecting server's machines
 * port answering for the Project out of the scenario's fleet state.
 */
const storeClosers: (() => void)[] = [];
afterEach(() => {
  while (storeClosers.length > 0) storeClosers.pop()!();
});

function harness() {
  /** Every request this server made to a machine, by alias. */
  const asked: string[] = [];
  /** Whether this server holds a connection to the machine, and the further machines of a scenario. */
  const fleet: { connected: boolean; others: FleetMachine[] } = { connected: true, others: [] };

  // The machine: its own Sessions, bindings and admin, over its own stores.
  const machineStores = makeStores();
  storeClosers.push(machineStores.close);
  seedUser(machineStores.db, "machine-admin");
  machineStores.projects.insert({
    projectId: PROJECT,
    ownerUserId: "machine-admin",
    createdAt: new Date().toISOString(),
  });
  const machineIdentities = new TestIdentities();
  const machine: Side = {
    stores: machineStores,
    admin: machineIdentities.add("machine-admin", true),
    app: new Hono<AppEnv>(),
  };
  machine.app.onError(handleError);
  machine.app.use("*", machineIdentities.middleware());
  machine.app.route(
    "/api/messaging",
    messagingAccountsRoutes({
      messagingRepo: machineStores.messagingRepo,
      sessionsRepo: machineStores.sessionsRepo,
    }),
  );
  machine.app.route(
    "/api/sessions",
    sessionMessagingRoutes({
      messaging: stubBridge(),
      messagingRepo: machineStores.messagingRepo,
      access: machineStores.access,
      scopeNodes: machineStores.scopeNodes,
      sessionsRepo: machineStores.sessionsRepo,
      scanFlows: [],
    }),
  );

  // The machine's API the way the connecting server sees it: its real accounts route, called
  // with the machine admin's identity.
  const machineApi: MessagingMachineApi = {
    request: async (method, path) => {
      const res = await machine.app.request(path, {
        method,
        headers: { "x-test-user": JSON.stringify(machine.admin) },
      });
      return { status: res.status, text: await res.text() };
    },
  };

  /** Wraps a machine's api so the test can read who was asked, by alias. */
  const recorded = (m: FleetMachine): FleetMachine => ({
    ...m,
    api:
      m.api === null
        ? null
        : {
            request: (method, path, body) => {
              asked.push(m.alias);
              return m.api!.request(method, path, body);
            },
          },
  });

  // The server that connects the machine: the holders route over its own stores, its machines
  // port reading the scenario's fleet state at ask time.
  const adopterStores = makeStores();
  storeClosers.push(adopterStores.close);
  seedUser(adopterStores.db, "admin");
  adopterStores.projects.insert({
    projectId: PROJECT,
    ownerUserId: "admin",
    createdAt: new Date().toISOString(),
  });
  const adopterIdentities = new TestIdentities();
  const adopter: Side = {
    stores: adopterStores,
    admin: adopterIdentities.add("admin", true),
    app: new Hono<AppEnv>(),
  };
  adopter.app.onError(handleError);
  adopter.app.use("*", adopterIdentities.middleware());
  adopter.app.route(
    "/api/projects/:projectId/messaging",
    messagingAccountHoldersRoutes({
      messagingRepo: adopterStores.messagingRepo,
      sessionsRepo: adopterStores.sessionsRepo,
      access: adopterStores.access,
      machines: {
        projectApis: async (projectId) =>
          projectId !== PROJECT
            ? []
            : [
                {
                  machineId: MACHINE,
                  alias: ALIAS,
                  api: fleet.connected ? machineApi : null,
                },
                ...fleet.others,
              ].map(recorded),
      },
    }),
  );
  adopter.app.route(
    "/api/sessions",
    sessionMessagingRoutes({
      messaging: stubBridge(),
      messagingRepo: adopterStores.messagingRepo,
      access: adopterStores.access,
      scopeNodes: adopterStores.scopeNodes,
      sessionsRepo: adopterStores.sessionsRepo,
      scanFlows: [],
    }),
  );

  /** A Session on `side` with the bot saved, and turned on unless `enabled` is false. */
  const bot = async (side: Side, appId: string, enabled = true) => {
    const sessionId = nextId("session");
    side.stores.insertSession(sessionId, { projectId: PROJECT });
    const api = testClient(side.app, side.admin);
    const base = `/api/sessions/${sessionId}/messaging/feishu`;
    expect((await api.put(base, { appId, appSecret: SECRET })).status).toBe(200);
    if (enabled) expect((await api.post(`${base}/state`, { enabled: true })).status).toBe(200);
    return sessionId;
  };

  return { adopter, machine, adopterIdentities, machineIdentities, fleet, asked, bot };
}

type Harness = ReturnType<typeof harness>;

/** The holders answer for one account, as `who` (the connecting server's admin by default). */
async function holdersOf(h: Harness, appId: string, who: TestUser = h.adopter.admin) {
  const res = await testClient(h.adopter.app, who).get(
    `/api/projects/${PROJECT}/messaging/account-holders?channel=feishu&accountId=${encodeURIComponent(appId)}`,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as MessagingAccountHoldersResponse;
}

describe("which server has a messaging bot enabled", () => {
  it("names this server for a bot enabled on one of its Sessions, and no Session", async () => {
    const h = harness();
    const appId = nextAppId();
    const sessionId = await h.bot(h.adopter, appId);

    const res = await testClient(h.adopter.app, h.adopter.admin).get(
      `/api/projects/${PROJECT}/messaging/account-holders?channel=feishu&accountId=${appId}`,
    );
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      holders: [{ machineId: null, alias: null }],
      unreachable: [],
    });
    expect(text).not.toContain(sessionId);
  });

  it("names the machine by its alias for a bot enabled on one of the machine's Sessions", async () => {
    const h = harness();
    const appId = nextAppId();
    await h.bot(h.machine, appId);

    expect(await holdersOf(h, appId)).toEqual({
      holders: [{ machineId: MACHINE, alias: ALIAS }],
      unreachable: [],
    });
  });

  it("answers the machine's admin with its enabled accounts and nothing else, and refuses anyone else", async () => {
    const h = harness();
    const enabled = nextAppId();
    const sessionId = await h.bot(h.machine, enabled);
    await h.bot(h.machine, nextAppId(), false);

    const res = await testClient(h.machine.app, h.machine.admin).get(MESSAGING_ACCOUNTS_PATH);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ accounts: [{ channel: "feishu", accountId: enabled }] });
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(sessionId);

    const member = h.machineIdentities.add(nextId("fleet_member"));
    const refused = await testClient(h.machine.app, member).get(MESSAGING_ACCOUNTS_PATH);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe("admin_required");
  });

  it("names nobody for a bot saved on both servers and enabled on neither", async () => {
    const h = harness();
    const appId = nextAppId();
    await h.bot(h.adopter, appId, false);
    await h.bot(h.machine, appId, false);

    expect(await holdersOf(h, appId)).toEqual({ holders: [], unreachable: [] });
  });

  it("names nobody for a bot left enabled on a Session that no longer exists", async () => {
    const h = harness();
    const appId = nextAppId();
    const sessionId = await h.bot(h.adopter, appId);
    // Gone the way a bulk Agent or Project delete leaves it: the index row, not the binding.
    h.adopter.stores.sessionsRepo.deleteById(sessionId);

    expect(await holdersOf(h, appId)).toEqual({ holders: [], unreachable: [] });
  });

  it("lists a machine it is not connected to as not connected, and still answers for itself", async () => {
    const h = harness();
    const appId = nextAppId();
    await h.bot(h.adopter, appId);
    h.fleet.connected = false;

    expect(await holdersOf(h, appId)).toEqual({
      holders: [{ machineId: null, alias: null }],
      unreachable: [{ machineId: MACHINE, alias: ALIAS, reason: "not_connected" }],
    });
  });

  it("lists a machine whose build has no accounts route as an older build", async () => {
    const h = harness();
    const appId = nextAppId();
    await h.bot(h.machine, appId);
    // What a build from before the route answers for it: the platform's own not-found.
    const notFound = JSON.stringify({
      error: { code: "not_found", message: "Endpoint does not exist." },
    });
    h.fleet.others = [
      {
        machineId: "older-build-0001",
        alias: "old",
        api: { request: async () => ({ status: 404, text: notFound }) },
      },
    ];

    expect(await holdersOf(h, appId)).toEqual({
      holders: [{ machineId: MACHINE, alias: ALIAS }],
      unreachable: [{ machineId: "older-build-0001", alias: "old", reason: "older_build" }],
    });
  });

  it.each([
    [
      "drops the connection",
      async () => {
        throw new Error("the machine's server closed mid-answer");
      },
    ],
    ["answers an error status", async () => ({ status: 500, text: "{}" })],
    [
      "answers something other than the accounts list",
      async () => ({ status: 200, text: "<html>" }),
    ],
  ])("lists a machine that %s as failed", async (_what, answer) => {
    const h = harness();
    const appId = nextAppId();
    await h.bot(h.machine, appId);
    h.fleet.others = [{ machineId: "failing-0001", alias: "flaky", api: { request: answer } }];

    expect(await holdersOf(h, appId)).toEqual({
      holders: [{ machineId: MACHINE, alias: ALIAS }],
      unreachable: [{ machineId: "failing-0001", alias: "flaky", reason: "failed" }],
    });
  });

  it("answers a member who is not an admin for this server alone, and someone outside not at all", async () => {
    const h = harness();
    const appId = nextAppId();
    await h.bot(h.adopter, appId);
    await h.bot(h.machine, appId);
    const member = h.adopterIdentities.add(nextId("fleet_member"));
    seedUser(h.adopter.stores.db, member.userId);
    h.adopter.stores.members.insert({
      projectId: PROJECT,
      userId: member.userId,
      createdAt: new Date().toISOString(),
    });

    expect(await holdersOf(h, appId, member)).toEqual({
      holders: [{ machineId: null, alias: null }],
      unreachable: [],
    });
    expect(h.asked).toEqual([]);
    // An admin asking the same is answered for the machine too.
    expect((await holdersOf(h, appId)).holders).toEqual([
      { machineId: null, alias: null },
      { machineId: MACHINE, alias: ALIAS },
    ]);

    const stranger = h.adopterIdentities.add(nextId("fleet_stranger"));
    const refused = await testClient(h.adopter.app, stranger).get(
      `/api/projects/${PROJECT}/messaging/account-holders?channel=feishu&accountId=${appId}`,
    );
    expect(refused.status).toBe(404);
    expect(await errorCode(refused)).toBe("project_not_found");
  });

  it.each([
    ["no channel", "accountId=cli_any"],
    ["an unknown channel", "channel=slack&accountId=cli_any"],
    ["an empty account id", "channel=feishu&accountId=%20"],
  ])("refuses a question with %s", async (_what, query) => {
    const h = harness();
    const res = await testClient(h.adopter.app, h.adopter.admin).get(
      `/api/projects/${PROJECT}/messaging/account-holders?${query}`,
    );
    expect(res.status).toBe(400);
    expect(h.asked).toEqual([]);
  });
});
