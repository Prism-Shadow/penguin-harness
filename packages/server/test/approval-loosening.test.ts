/**
 * Who may loosen what holds a conversation back, through the real routes: a Session's approval
 * mode and sandbox, and the approval mode a Project's new chats start with.
 *
 * - Given the local API token, which every command of an Agent carries, a change to a looser mode
 *   is 403 `human_required` with a sentence that names the user as the one who can make it, and
 *   nothing of the request is stored: not its title, not its archive mark.
 * - Given the token, a stricter mode is stored, and so is the mode already set, the rest of the
 *   request with it.
 * - Given a person's sign-in, over HTTP or over the Web App's socket, and given the session Penguin
 *   Remote exchanges the token for, the mode goes both ways.
 * - Given the user tightens the mode while the token's request is still on its way in, the token's
 *   request is judged against the tightened mode.
 * - The sandbox goes by the same rule: more file access or more network is looser, also when the
 *   other of the two gets stricter in the same request. A request that tightens one of the two
 *   levels and loosens the other is refused whole.
 * - The defaults for new chats go by it too. Defaults that name no mode count as what a new chat
 *   gets then: the default sandbox preset's mode, else `allow-all`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  ApprovalMode,
  SessionInfo,
  SessionSandbox,
} from "@prismshadow/penguin-library-session";
import type { ChatDefaultsDto } from "@prismshadow/penguin-library-project";
import { ADMIN_USER_ID } from "../src/auth/service.js";
import type { Http } from "../src/http/app.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  remoteSessionCookie,
  tokenClient,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";

let t: TestApp;
let person: ReturnType<typeof apiClient>;
let agent: ReturnType<typeof tokenClient>;
let count = 0;

beforeAll(async () => {
  t = await createTestApp();
  person = apiClient(t.app, (await loginAdmin(t.app)).cookie);
  agent = tokenClient(t.app, t.deps.authService.localApiToken()!);
});
afterAll(async () => {
  await t?.cleanup();
});

type Level = Pick<SessionSandbox, "mode" | "network">;
const level = (mode: Level["mode"], network: Level["network"]): Level => ({ mode, network });

/** The policy as a Session's row holds it: an open network is left out. */
const stored = ({ mode, network }: Level) => ({
  mode,
  ...(network === "open" ? {} : { network }),
});

/** A conversation on `approvalMode`, in `sandbox` when one is given; its path. */
function conversation(approvalMode: ApprovalMode, sandbox?: Level): string {
  count += 1;
  const sessionId = `session-2026-12-28-09-00-00-${String(count).padStart(8, "0")}`;
  t.deps.sessionsRepo.insert({
    sessionId,
    projectId: "default_project",
    agentId: "default_agent",
    provider: "custom",
    modelId: "m-x",
    workspace: "/tmp/approval-loosening",
    approvalMode,
    ...(sandbox !== undefined ? { sandbox: stored(sandbox) } : {}),
    title: "before",
    client: "web",
    hasTrace: false,
    createdAt: "2026-12-28T09:00:00.000Z",
    lastActiveAt: "2026-12-28T09:00:00.000Z",
  });
  return `/api/sessions/${sessionId}`;
}
const read = async (path: string) =>
  ((await (await person.get(path)).json()) as { session: SessionInfo }).session;

async function expectRefused(res: Response): Promise<void> {
  expect(res.status).toBe(403);
  const { error } = (await res.json()) as { error: { code: string; message: string } };
  expect(error.code).toBe("human_required");
  expect(error.message).toMatch(/only the user can/i);
}

/** The Agent's PATCH of `path`, its body still on the way until `finish` is called. */
function latePatch(path: string, body: unknown): { answer: Promise<Response>; finish: () => void } {
  let finish = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      finish = () => {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
        controller.close();
      };
    },
  });
  const answer = t.app.request(path, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${t.deps.authService.localApiToken()!}`,
      "content-type": "application/json",
    },
    body: stream,
    duplex: "half",
  } as RequestInit) as Promise<Response>;
  return { answer, finish };
}

const LOOSER: [ApprovalMode, ApprovalMode][] = [
  ["always-ask", "allow-all"],
  ["always-ask", "read-only"],
  ["read-only", "allow-all"],
  ["deny-all", "always-ask"],
];

describe("the local API token on a conversation's approval mode", () => {
  it.each(LOOSER)("is refused %s to %s, and nothing of the request is stored", async (from, to) => {
    const path = conversation(from);
    const res = await agent.patch(path, { approvalMode: to, title: "after", archived: true });
    await expectRefused(res);
    expect(await read(path)).toMatchObject({ approvalMode: from, title: "before" });
    expect((await read(path)).archived ?? false).toBe(false);
  });

  it.each(LOOSER)("may go back, to %s from %s", async (to, from) => {
    const path = conversation(from);
    expect((await agent.patch(path, { approvalMode: to })).status).toBe(200);
    expect((await read(path)).approvalMode).toBe(to);
  });

  it("may write the mode already set, and the rest of the request with it", async () => {
    const path = conversation("always-ask");
    expect((await agent.patch(path, { approvalMode: "always-ask", title: "after" })).status).toBe(
      200,
    );
    expect(await read(path)).toMatchObject({ approvalMode: "always-ask", title: "after" });
  });

  it("is judged by the mode the user set while its request was on the way", async () => {
    const path = conversation("allow-all");
    const { answer, finish } = latePatch(path, { approvalMode: "allow-all" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await person.patch(path, { approvalMode: "always-ask" })).status).toBe(200);
    finish();
    expect((await answer).status).toBe(403);
    expect((await read(path)).approvalMode).toBe("always-ask");
  });
});

const WIDER: [Level, Partial<Level>][] = [
  [level("read-only", "none"), { mode: "workspace-write" }],
  [level("workspace-write", "none"), { network: "open" }],
  [level("workspace-write", "local"), { mode: "danger-full-access", network: "open" }],
  [level("workspace-write", "none"), { mode: "read-only", network: "open" }],
  [level("read-only", "open"), { mode: "danger-full-access", network: "none" }],
];

describe("the local API token on a conversation's sandbox", () => {
  it.each(WIDER)("is refused %j to %j, and nothing of the request is stored", async (from, to) => {
    const path = conversation("always-ask", from);
    const res = await agent.patch(path, { sandbox: to, approvalMode: "deny-all", title: "after" });
    await expectRefused(res);
    const kept = await read(path);
    expect(kept).toMatchObject({ approvalMode: "always-ask", title: "before", sandbox: from });
  });

  it.each([
    ["narrows both", { mode: "read-only", network: "none" }],
    ["narrows the network alone", { network: "none" }],
    ["repeats the present one", { mode: "workspace-write", network: "open" }],
  ])("is stored when it %s", async (_what, sandbox) => {
    const path = conversation("always-ask", level("workspace-write", "open"));
    expect((await agent.patch(path, { sandbox, title: "after" })).status).toBe(200);
    const now = await read(path);
    expect(now.title).toBe("after");
    expect(now.sandbox).toMatchObject({ mode: "workspace-write", ...sandbox });
  });

  it("does not come with a looser approval mode, however narrow it is", async () => {
    const path = conversation("always-ask", level("workspace-write", "open"));
    const sandbox = level("read-only", "none");
    await expectRefused(await agent.patch(path, { sandbox, approvalMode: "allow-all" }));
    expect(await read(path)).toMatchObject({
      approvalMode: "always-ask",
      sandbox: { mode: "workspace-write", network: "open" },
    });
  });

  it("keeps the file mode the user narrowed while its request about the network was on the way", async () => {
    const path = conversation("always-ask", level("danger-full-access", "open"));
    const { answer, finish } = latePatch(path, { sandbox: { network: "none" } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await person.patch(path, { sandbox: { mode: "read-only" } })).status).toBe(200);
    finish();
    expect((await answer).status).toBe(200);
    expect((await read(path)).sandbox).toMatchObject({ mode: "read-only", network: "none" });
  });
});

describe("the local API token on the defaults for new chats", () => {
  const url = "/api/projects/default_project/chat-defaults";
  const defaults = async () => (await (await person.get(url)).json()) as ChatDefaultsDto;

  it("is refused a looser mode and defaults that leave the mode out, and stores nothing", async () => {
    const set = { approvalMode: "always-ask", workspace: "/srv/before" };
    expect((await person.put(url, set)).status).toBe(200);
    for (const body of [
      { approvalMode: "allow-all", workspace: "/srv/after" },
      { approvalMode: "read-only", workspace: "/srv/after" },
      { workspace: "/srv/after" },
      {},
    ]) {
      await expectRefused(await agent.put(url, body));
      expect(await defaults()).toMatchObject(set);
    }
  });

  it("may tighten the mode, and change the rest beside the present one", async () => {
    expect((await person.put(url, {})).status).toBe(200);
    // Naming no mode is `allow-all` here, so saying so loosens nothing.
    for (const approvalMode of ["allow-all", "always-ask", "deny-all"] as const) {
      expect((await agent.put(url, { approvalMode })).status).toBe(200);
      expect((await defaults()).approvalMode).toBe(approvalMode);
    }
    const body = { approvalMode: "deny-all", workspace: "/srv/after" };
    expect((await agent.put(url, body)).status).toBe(200);
    expect(await defaults()).toMatchObject(body);
  });

  it("is held to the default sandbox preset's mode where the defaults name none", async () => {
    const preset = (values: unknown) =>
      person.put("/api/admin/plugin-config", { name: "sandbox", values });
    const asking = { "read-only": { approvalMode: "always-ask" } };
    expect(
      (await preset({ enabled: true, defaultPreset: "read-only", presets: asking })).status,
    ).toBe(200);
    try {
      expect((await person.put(url, {})).status).toBe(200);
      await expectRefused(await agent.put(url, { approvalMode: "allow-all" }));
      expect((await defaults()).approvalMode).toBeUndefined();
      expect((await agent.put(url, { approvalMode: "always-ask" })).status).toBe(200);
      expect((await agent.put(url, {})).status).toBe(200);
    } finally {
      expect((await preset({ enabled: false })).status).toBe(200);
    }
  });

  it("does not bind a person", async () => {
    for (const body of [{ approvalMode: "deny-all" }, { approvalMode: "allow-all" }, {}]) {
      expect((await person.put(url, body)).status).toBe(200);
      expect((await defaults()).approvalMode).toBe(body.approvalMode);
    }
  });
});

describe("a person on a conversation's approval mode and sandbox", () => {
  const bothWays = async (patch: (path: string, body: unknown) => Promise<Response>) => {
    const path = conversation("always-ask");
    for (const approvalMode of ["allow-all", "deny-all", "read-only"] as const) {
      expect((await patch(path, { approvalMode })).status).toBe(200);
      expect((await read(path)).approvalMode).toBe(approvalMode);
    }
    for (const sandbox of [level("read-only", "none"), level("danger-full-access", "open")]) {
      expect((await patch(path, { sandbox })).status).toBe(200);
      expect((await read(path)).sandbox).toMatchObject(sandbox);
    }
  };

  it("loosens and tightens them with a sign-in", () =>
    bothWays(async (p, b) => person.patch(p, b)));

  it("loosens and tightens them from the Web App's socket", () =>
    bothWays((path, body) =>
      t.boot.tree.api<Http>("ApiModule", "Http").fetchAs(
        ADMIN_USER_ID,
        new Request(`http://localhost${path}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      ),
    ));

  it("loosens and tightens them through Penguin Remote", async () => {
    const cookie = await remoteSessionCookie(t.app, t.deps.authService.localApiToken()!);
    const remote = apiClient(t.app, cookie);
    await bothWays(async (p, b) => remote.patch(p, b));
  });
});
