/**
 * Who may change a conversation's approval mode, through the real Session routes.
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
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApprovalMode, SessionInfo } from "@prismshadow/penguin-library-session";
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

/** A conversation on `approvalMode`; its path. */
function conversation(approvalMode: ApprovalMode): string {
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
    expect(res.status).toBe(403);
    const { error } = (await res.json()) as { error: { code: string; message: string } };
    expect(error.code).toBe("human_required");
    expect(error.message).toMatch(/only the user can/i);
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
    let finish = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finish = () => {
          controller.enqueue(new TextEncoder().encode('{"approvalMode":"allow-all"}'));
          controller.close();
        };
      },
    });
    const late = t.app.request(path, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${t.deps.authService.localApiToken()!}`,
        "content-type": "application/json",
      },
      body,
      duplex: "half",
    } as RequestInit);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await person.patch(path, { approvalMode: "always-ask" })).status).toBe(200);
    finish();
    expect((await late).status).toBe(403);
    expect((await read(path)).approvalMode).toBe("always-ask");
  });
});

describe("a person on a conversation's approval mode", () => {
  const bothWays = async (patch: (path: string, body: unknown) => Promise<Response>) => {
    const path = conversation("always-ask");
    for (const approvalMode of ["allow-all", "deny-all", "read-only"] as const) {
      expect((await patch(path, { approvalMode })).status).toBe(200);
      expect((await read(path)).approvalMode).toBe(approvalMode);
    }
  };

  it("loosens and tightens it with a sign-in", () => bothWays(async (p, b) => person.patch(p, b)));

  it("loosens and tightens it from the Web App's socket", () =>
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

  it("loosens and tightens it through Penguin Remote", async () => {
    const cookie = await remoteSessionCookie(t.app, t.deps.authService.localApiToken()!);
    const remote = apiClient(t.app, cookie);
    await bothWays(async (p, b) => remote.patch(p, b));
  });
});
