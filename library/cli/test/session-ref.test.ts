/**
 * Session reference resolution, `id/<payload>` encoding, and in-session auth guard (`src/client.ts`):
 *
 * - Given a standard `session-YYYY-MM-DD-HH-mm-ss-<8hex>` id (including surrounding whitespace),
 *   when resolved or shortened, then `resolveSessionRef` passes it straight through without
 *   requesting `/agents`, `shortSessionId` shortens only standard session ids, and `hintSessionRef`
 *   switches to `id/<id>` when `enforceProject` is set.
 * - Given an exact non-standard/imported `sessionId` (`task-1` or `id:review`) alongside a
 *   superstring (`task-10` or `prefix-id:review`), when resolved, then the exact match
 *   short-circuits without breaking existing `id:review` syntax.
 * - Given a fragment matching one session, then it resolves; matching several (`-m-deadbeef`,
 *   `draft `, `draft  `, `München`, `O’Brien`), then `formatSessionRef` / `exactSessionRef` emit
 *   pure ASCII `id/<payload>` tokens (`id/-m-deadbeef`, `id/draft.20`, `id/draft.20.20`,
 *   `id/M.u00fcnchen`, `id/O.u2019Brien`) that round-trip losslessly across `cmd.exe`, PowerShell,
 *   and POSIX shells.
 * - Given `id/<payload>`, when resolved, then it checks only `/api/projects/<projectId>/agents/...`
 *   (never `/api/sessions/<id>`), skips `404 agent_not_found` while propagating `404 project_not_found`,
 *   and rejects malformed/dot/slash payloads without HTTP calls.
 * - Given a whitespace-only `PENGUIN_SESSION_ID` (`"   "`), when a loopback request fails with
 *   `403 human_required`, then `ServerClient` treats the caller as inside a session and does not
 *   retry with the person's stored sign-in.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decodeExactSessionId,
  decodeFragmentSessionRef,
  exactSessionRef,
  formatSessionRef,
  fragmentSessionRef,
  hintSessionRef,
  resolveSessionRef,
  sanitizeTerminalText,
  ServerClient,
  shellQuoteServerOrigin,
  shortSessionId,
} from "../src/client.js";
import { normalizeServerUrl } from "../src/connection.js";
import { sessionFile } from "../src/stored-sign-in.js";
import type { ClientMessages } from "../src/messages.js";

const messages: ClientMessages = {
  client: {
    invalidServerUrl: (v) => `invalid:${v}`,
    remoteNeedsToken: (u) => `remote:${u}`,
    noServer: () => "noServer",
    autoStartUnavailable: () => "autoStartUnavailable",
    autoStartFailed: (p) => `autoStartFailed:${p}`,
    autoStarted: (u, p) => `autoStarted:${u}:${p}`,
    noToken: (u, p) => `noToken:${u}:${p}`,
    authFailed: (u) => `authFailed:${u}`,
    httpError: (s, c, m) => `http:${s}:${c}:${m}`,
    noDefaultModel: () => "noDefaultModel",
    sessionNotFound: (ref, projectId) => `not_found:${ref}:${projectId}`,
    sessionAmbiguous: (ref, candidates) => `ambiguous:${ref}:${candidates.join(",")}`,
    streamLost: (d) => `streamLost:${d}`,
    streamResynced: () => "streamResynced",
    timeoutInvalid: (v) => `timeoutInvalid:${v}`,
    stillRunning: (id) => `stillRunning:${id}`,
    callerDefaultsFailed: (id) => `callerDefaultsFailed:${id}`,
    latestSession: (id) => `[latest] ${id}`,
    noSessionsYet: (a, p) => `noSessionsYet:${a}:${p}`,
  },
};

describe("resolveSessionRef", () => {
  let root: string;
  let requests: string[];
  let sessionsByAgent: Record<string, string[]>;
  let hubForwardedRemoteSessions: Set<string>;
  let savedToken: string | undefined;
  let savedSessionId: string | undefined;

  beforeEach(() => {
    savedToken = process.env.PENGUIN_API_TOKEN;
    savedSessionId = process.env.PENGUIN_SESSION_ID;
    delete process.env.PENGUIN_API_TOKEN;
    delete process.env.PENGUIN_SESSION_ID;
    root = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-lib-cli-ref-"));
    requests = [];
    sessionsByAgent = {};
    hubForwardedRemoteSessions = new Set();
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      requests.push(url.pathname);
      if (url.pathname === "/api/projects/p1/agents") {
        return Response.json({
          agents: Object.keys(sessionsByAgent).map((agentId) => ({ agentId })),
        });
      }
      const sessionMatch = /^\/api\/sessions\/([^/]+)$/.exec(url.pathname);
      if (sessionMatch) {
        const id = decodeURIComponent(sessionMatch[1]!);
        if (hubForwardedRemoteSessions.has(id)) {
          return Response.json({ session: { sessionId: id, projectId: "p1" } });
        }
        return Response.json(
          { error: { code: "not_found", message: "not found" } },
          { status: 404 },
        );
      }
      const m = /^\/api\/projects\/p1\/agents\/([^/]+)\/sessions$/.exec(url.pathname);
      if (m) {
        const agentId = decodeURIComponent(m[1]!);
        if (agentId === "vanished_agent") {
          return Response.json(
            { error: { code: "agent_not_found", message: "deleted" } },
            { status: 404 },
          );
        }
        if (agentId === "revoked_project_agent") {
          return Response.json(
            { error: { code: "project_not_found", message: "revoked" } },
            { status: 404 },
          );
        }
        const ids = sessionsByAgent[agentId] ?? [];
        return Response.json({
          sessions: ids.map((sessionId) => ({ sessionId, agentId })),
        });
      }
      return Response.json({ error: { code: "not_found", message: "not found" } }, { status: 404 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (savedToken === undefined) delete process.env.PENGUIN_API_TOKEN;
    else process.env.PENGUIN_API_TOKEN = savedToken;
    if (savedSessionId === undefined) delete process.env.PENGUIN_SESSION_ID;
    else process.env.PENGUIN_SESSION_ID = savedSessionId;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function makeClient(): ServerClient {
    return new ServerClient(
      {
        baseUrl: "http://127.0.0.1:7399",
        root,
        autoStarted: false,
        loopback: true,
        fromRoot: false,
      },
      messages,
    );
  }

  it("passes a standard full session id through without querying the server and encodes non-bare refs as pure ASCII id/<payload>", async () => {
    const id = "session-2026-08-25-10-00-00-00c0ffee";
    await expect(resolveSessionRef(makeClient(), "p1", `  ${id}  `, messages)).resolves.toBe(id);
    expect(requests).toEqual([]);
    expect(shortSessionId(id)).toBe("00c0ffee");
    expect(shortSessionId("-t-deadbeef")).toBe("-t-deadbeef");
    expect(shortSessionId("custom-deadbeef")).toBe("custom-deadbeef");
    expect(hintSessionRef(id)).toBe(id);
    expect(hintSessionRef(id, { enforceProject: true })).toBe(`id/${id}`);
    expect(shellQuoteServerOrigin("http://127.0.0.1:7399")).toBe("http://127.0.0.1:7399");
    expect(shellQuoteServerOrigin("http://build~test.local:7777")).toBe(
      "http://build~test.local:7777",
    );
    expect(normalizeServerUrl("http://build~test.local:7777/path", messages).origin).toBe(
      "http://build~test.local:7777",
    );
    expect(() => normalizeServerUrl("https://qa$stage.example", messages)).toThrow(
      "invalid:https://qa$stage.example",
    );
    expect(shellQuoteServerOrigin("http://[::1]:7399")).toBe('"http://[::1]:7399"');
    expect(shellQuoteServerOrigin("https://qa$stage.example")).toBeNull();
    expect(fragmentSessionRef("draft one")).toBe("frag/draft.20one");
    expect(decodeFragmentSessionRef("frag/draft.20one")).toBe("draft one");
    expect(fragmentSessionRef("O’Brien")).toBe("frag/O.u2019Brien");
    expect(decodeFragmentSessionRef("frag/O.u2019Brien")).toBe("O’Brien");
    expect(decodeFragmentSessionRef("frag/.2e")).toBe(".");
    expect(decodeFragmentSessionRef("frag/")).toBeNull();
    expect(decodeFragmentSessionRef("frag/a/b")).toBeNull();
    expect(decodeFragmentSessionRef("frag/a.2fb")).toBeNull();
    expect(sanitizeTerminalText("evil\x1b[31m\t")).toBe("evil\\x1b[31m\\x09");
    expect(formatSessionRef("id:review")).toBe("id:review");
    expect(formatSessionRef("-t-deadbeef")).toBe("id/-t-deadbeef");
    expect(formatSessionRef("draft ")).toBe("id/draft.20");
    expect(formatSessionRef("draft  ")).toBe("id/draft.20.20");
    expect(formatSessionRef("München")).toBe("id/M.u00fcnchen");
    expect(formatSessionRef("O’Brien")).toBe("id/O.u2019Brien");
    expect(formatSessionRef("qa$stage&calc")).toBe("id/qa.24stage.26calc");
    for (const sample of [
      "task-1",
      "-t-deadbeef",
      "id:review",
      "draft ",
      "draft  ",
      "   ",
      "release draft-deadbeef",
      "v1.2.3",
      "München",
      "O’Brien",
      "qa$stage&calc",
    ]) {
      const encoded = exactSessionRef(sample);
      expect(encoded).toMatch(/^id\/[A-Za-z0-9_.:-]+$/);
      expect(decodeExactSessionId(encoded)).toBe(sample);
    }
  });

  it("short-circuits exact sessionIds (including id:review) alongside superstrings", async () => {
    sessionsByAgent = { a1: ["task-10", "task-1", "prefix-id:review", "id:review", "review"] };
    await expect(resolveSessionRef(makeClient(), "p1", "task-1", messages)).resolves.toBe("task-1");
    await expect(resolveSessionRef(makeClient(), "p1", "id:review", messages)).resolves.toBe(
      "id:review",
    );

    sessionsByAgent = { a1: ["task-10"], a2: ["task-1"] };
    await expect(resolveSessionRef(makeClient(), "p1", "task-1", messages)).resolves.toBe("task-1");

    requests = [];
    sessionsByAgent = { a1: ["task-1", "task-10"], a2: ["other-session"] };
    await expect(resolveSessionRef(makeClient(), "p1", "task-1", messages)).resolves.toBe("task-1");
    expect(requests).toEqual(["/api/projects/p1/agents", "/api/projects/p1/agents/a1/sessions"]);
  });

  it("resolves unique substring fragments and formats ambiguous candidates with id/<payload> when needed", async () => {
    sessionsByAgent = { a1: ["task-10", "other-2", "release draft one", "team O’Brien", "v1.2"] };
    await expect(resolveSessionRef(makeClient(), "p1", "task-1", messages)).resolves.toBe(
      "task-10",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "frag/draft.20one", messages)).resolves.toBe(
      "release draft one",
    );
    await expect(
      resolveSessionRef(makeClient(), "p1", "frag/O.u2019Brien", messages),
    ).resolves.toBe("team O’Brien");
    await expect(resolveSessionRef(makeClient(), "p1", "frag/.2e", messages)).resolves.toBe("v1.2");
    await expect(resolveSessionRef(makeClient(), "p1", "frag/", messages)).rejects.toThrow(
      "not_found:frag/:p1",
    );

    sessionsByAgent = { a1: ["-m-deadbeef", "draft deadbeef ", "id:deadbeef"] };
    await expect(resolveSessionRef(makeClient(), "p1", "deadbeef", messages)).rejects.toThrow(
      "ambiguous:deadbeef:id/-m-deadbeef,id/draft.20deadbeef.20,id:deadbeef",
    );
  });

  it("enforces host-project boundaries on id/<payload>, skips only 404 agent_not_found, and propagates 404 project_not_found", async () => {
    sessionsByAgent = { a1: ["only-session"] };
    await expect(resolveSessionRef(makeClient(), "p1", "", messages)).rejects.toThrow(
      "not_found::p1",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "   ", messages)).rejects.toThrow(
      "not_found::p1",
    );
    expect(requests).toEqual([]);

    sessionsByAgent = {
      vanished_agent: [],
      a2: [
        "-t-deadbeef",
        "--json",
        "id:review",
        "draft ",
        "draft  ",
        "München",
        "O’Brien",
        "-session-2026-08-25-10-00-00-1234abcd",
      ],
    };
    hubForwardedRemoteSessions.add("other-project-machine-session");

    await expect(resolveSessionRef(makeClient(), "p1", "  id/--json  ", messages)).resolves.toBe(
      "--json",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "id/id:review", messages)).resolves.toBe(
      "id:review",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "id/draft.20", messages)).resolves.toBe(
      "draft ",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "id/draft.20.20", messages)).resolves.toBe(
      "draft  ",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "id/M.u00fcnchen", messages)).resolves.toBe(
      "München",
    );
    await expect(resolveSessionRef(makeClient(), "p1", "id/O.u2019Brien", messages)).resolves.toBe(
      "O’Brien",
    );

    // Host-project boundary: never consults `/api/sessions/<id>`.
    requests = [];
    await expect(
      resolveSessionRef(makeClient(), "p1", "id/other-project-machine-session", messages),
    ).rejects.toThrow("not_found:other-project-machine-session:p1");
    expect(requests.some((p) => p.startsWith("/api/sessions/"))).toBe(false);

    // `id/` never falls back to substring matching (`t-deadbeef` inside `-t-deadbeef`), and
    // escapes terminal control characters in `sessionNotFound`.
    await expect(resolveSessionRef(makeClient(), "p1", "id/t-deadbeef", messages)).rejects.toThrow(
      "not_found:t-deadbeef:p1",
    );
    await expect(
      resolveSessionRef(makeClient(), "p1", "id/evil.1b.5b31m", messages),
    ).rejects.toThrow("not_found:evil\\x1b.5b31m:p1".replace(".5b", "["));
    requests = [];
    for (const bad of ["id/", "id/.", "id/..", "id/.2e", "id/.2e.2e", "id/a/b", "id/a.2fb"]) {
      await expect(resolveSessionRef(makeClient(), "p1", bad, messages)).rejects.toThrow(
        `not_found:${bad}:p1`,
      );
    }
    expect(requests).toEqual([]);

    // Host-project binding persists onto subsequent `/api/sessions/:id/*` calls on the same client.
    const boundClient = makeClient();
    await expect(resolveSessionRef(boundClient, "p1", "id/id:review", messages)).resolves.toBe(
      "id:review",
    );
    expect(boundClient.boundSessionProject("id:review")).toBe("p1");

    // `404 project_not_found` (access revoked mid-walk) is rethrown, never swallowed as a vanished agent.
    sessionsByAgent = { revoked_project_agent: [], a2: ["task-1"] };
    await expect(resolveSessionRef(makeClient(), "p1", "task-1", messages)).rejects.toMatchObject({
      status: 404,
      code: "project_not_found",
    });
  });

  it("blocks stored sign-in retry when PENGUIN_SESSION_ID is whitespace-only", async () => {
    process.env.PENGUIN_API_TOKEN = "agent-token";
    process.env.PENGUIN_SESSION_ID = "   ";
    fs.writeFileSync(
      sessionFile(root),
      JSON.stringify({ server: "http://127.0.0.1:7399", userId: "admin", token: "human-cookie" }),
    );
    const seenHeaders: Array<Record<string, string>> = [];
    vi.stubGlobal("fetch", async (_input: string | URL | Request, init?: RequestInit) => {
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      return Response.json(
        { error: { code: "human_required", message: "human only" } },
        { status: 403 },
      );
    });
    await expect(makeClient().request("PUT", "/api/admin/settings", {})).rejects.toMatchObject({
      status: 403,
      code: "human_required",
    });
    expect(seenHeaders).toHaveLength(1);
    expect(seenHeaders[0]?.cookie).toBeUndefined();
  });
});
