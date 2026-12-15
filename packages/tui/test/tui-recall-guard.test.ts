/**
 * TUI queue recall safety guards (`src/tui/recall.ts`) and external editor failure handling
 * (`src/tui/external-editor.ts`).
 *
 * Scenarios:
 * - Given empty pending queues, when recall runs, it returns `empty` without making any HTTP request.
 * - Given a selected follow-up carrying images, files, or both (even when earlier follow-ups or
 *   pending steering items are plain text), when recall runs, it refuses without issuing `DELETE`,
 *   leaves the server queue untouched, and returns an actionable error.
 * - Given a selected pending steering entry carrying images or files, when recall runs, it refuses
 *   without issuing `DELETE` and returns an actionable error.
 * - Given a selected follow-up marked as an interrupt (alone or with attachments), when recall runs,
 *   it refuses without issuing `DELETE`, leaves the server queue untouched, and returns an actionable
 *   error explaining why.
 * - Given a refused recall, an explicit `locale` chooses English or Chinese, and omitting `locale`
 *   resolves the CLI locale from `PENGUIN_LANG` via `resolveLanguage()`.
 * - Given a plain-text follow-up (`images: 0, files: 0`, not an interrupt), when recall runs, it
 *   issues `DELETE /api/sessions/:id/follow-ups/:followUpId`, withdraws it from the server, and
 *   returns its text.
 * - Given only plain-text pending steering (`images: 0, files: 0`), when recall runs, it issues
 *   `DELETE /api/sessions/:id/steer/:steerId` and returns `recalled`; 409 `follow_up_started` and
 *   `not_pending` map to `already_started`, and other HTTP errors map to `error`.
 * - Given an in-progress draft and recalled text, `mergeRecalledDraft` prepends recalled text ahead
 *   of the draft without discarding either.
 * - Given missing `$VISUAL`/`$EDITOR` or a clean status-0 editor exit, `editDraftInExternalEditor`
 *   reports `missing_editor` or returns LF-normalized edited text and removes the temp directory.
 * - Given a signaled (`SIGTERM`), non-zero, status-null, or errored editor exit — even after the
 *   editor modifies or truncates the temp file — `editDraftInExternalEditor` returns `failed` so the
 *   caller preserves its draft, and removes the temp directory.
 */
import type { SpawnSyncReturns } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingFollowUpInfo, PendingSteeringInfo } from "@prismshadow/penguin-server/api";
import { getMessages, resolveConnection, ServerClient } from "@prismshadow/penguin-server/cli";
import { editDraftInExternalEditor, splitEditorCommand } from "../src/external-editor.js";
import { mergeRecalledDraft, recallLastQueuedMessage } from "../src/recall.js";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");
const SESSION_ID = "session-2026-12-14-03-00-00-abcd1234";

function spawnResult(overrides: Partial<SpawnSyncReturns<Buffer>>): SpawnSyncReturns<Buffer> {
  return {
    pid: 1234,
    output: [null, Buffer.alloc(0), Buffer.alloc(0)],
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    status: 0,
    signal: null,
    ...overrides,
  };
}

describe("recallLastQueuedMessage", () => {
  let server: FakeServer;
  let uninstall: () => void;
  let client: ServerClient;
  let savedLang: string | undefined;

  beforeEach(async () => {
    savedLang = process.env.PENGUIN_LANG;
    delete process.env.PENGUIN_LANG;
    server = new FakeServer();
    uninstall = server.install();
    server.addSession({ sessionId: SESSION_ID });
    client = new ServerClient(await resolveConnection({}, t), t);
  });

  afterEach(() => {
    uninstall();
    vi.unstubAllGlobals();
    if (savedLang === undefined) delete process.env.PENGUIN_LANG;
    else process.env.PENGUIN_LANG = savedLang;
  });

  it("returns empty without network requests when both queues are empty", async () => {
    const outcome = await recallLastQueuedMessage(client, SESSION_ID, {
      pendingFollowUps: [],
      pendingSteering: [],
    });

    expect(outcome).toEqual({ status: "empty" });
    expect(server.requests).toHaveLength(0);
  });

  it.each([
    {
      label: "images",
      followUp: { id: "fu-img", text: "see screenshot", images: 2, files: 0 },
      enPattern: /images.*Web App/i,
      zhPattern: /图片.*Web App/,
    },
    {
      label: "file attachments",
      followUp: { id: "fu-file", text: "read report", images: 0, files: 1 },
      enPattern: /file attachments.*Web App/i,
      zhPattern: /文件附件.*Web App/,
    },
    {
      label: "both images and files",
      followUp: { id: "fu-both", text: "check bundle", images: 1, files: 2 },
      enPattern: /images and file attachments.*Web App/i,
      zhPattern: /图片和文件附件.*Web App/,
    },
  ])(
    "refuses follow-up recall with $label before sending DELETE and leaves the server queue intact",
    async ({ followUp, enPattern, zhPattern }) => {
      const session = server.sessions.get(SESSION_ID)!;
      session.followUps.push(
        { id: "fu-plain", input: [{ text: "plain earlier" }] },
        { id: followUp.id, input: [{ text: followUp.text }] },
      );

      const queues = {
        pendingFollowUps: [
          { id: "fu-plain", text: "plain earlier", images: 0, files: 0 },
          followUp,
        ] satisfies PendingFollowUpInfo[],
        pendingSteering: [
          { id: "st-plain", text: "plain steer", images: 0, files: 0 },
        ] satisfies PendingSteeringInfo[],
      };

      const enOutcome = await recallLastQueuedMessage(client, SESSION_ID, queues, "en");
      expect(enOutcome.status).toBe("error");
      if (enOutcome.status === "error") {
        expect(enOutcome.message).toMatch(enPattern);
      }

      const zhOutcome = await recallLastQueuedMessage(client, SESSION_ID, queues, "zh");
      expect(zhOutcome.status).toBe("error");
      if (zhOutcome.status === "error") {
        expect(zhOutcome.message).toMatch(zhPattern);
      }

      expect(server.requests).toHaveLength(0);
      expect(session.followUps.map((f) => f.id)).toEqual(["fu-plain", followUp.id]);
    },
  );

  it.each([
    {
      label: "images",
      steer: { id: "st-img", text: "look at this", images: 1, files: 0 },
      pattern: /images.*Web App/i,
    },
    {
      label: "files",
      steer: { id: "st-file", text: "use csv", images: 0, files: 3 },
      pattern: /file attachments.*Web App/i,
    },
  ])(
    "refuses steering recall carrying $label without sending DELETE",
    async ({ steer, pattern }) => {
      const outcome = await recallLastQueuedMessage(
        client,
        SESSION_ID,
        {
          pendingFollowUps: [],
          pendingSteering: [steer],
        },
        "en",
      );

      expect(outcome.status).toBe("error");
      if (outcome.status === "error") {
        expect(outcome.message).toMatch(pattern);
      }
      expect(server.requests).toHaveLength(0);
    },
  );

  it("refuses recall of a pending interrupt (alone or with attachments) without sending DELETE", async () => {
    const session = server.sessions.get(SESSION_ID)!;
    session.followUps.push(
      { id: "fu-int", input: [{ text: "stop now" }] },
      { id: "fu-int-att", input: [{ text: "stop with file" }] },
    );

    const interruptOnly = await recallLastQueuedMessage(
      client,
      SESSION_ID,
      {
        pendingFollowUps: [
          { id: "fu-int", text: "stop now", images: 0, files: 0, interrupt: true },
        ],
        pendingSteering: [],
      },
      "en",
    );
    expect(interruptOnly.status).toBe("error");
    if (interruptOnly.status === "error") {
      expect(interruptOnly.message).toMatch(/interrupt.*Web App/i);
    }

    const interruptWithAttachmentsEn = await recallLastQueuedMessage(
      client,
      SESSION_ID,
      {
        pendingFollowUps: [
          { id: "fu-int-att", text: "stop with file", images: 1, files: 1, interrupt: true },
        ],
        pendingSteering: [],
      },
      "en",
    );
    expect(interruptWithAttachmentsEn.status).toBe("error");
    if (interruptWithAttachmentsEn.status === "error") {
      expect(interruptWithAttachmentsEn.message).toMatch(
        /interrupt.*images and file attachments.*Web App/i,
      );
    }

    const interruptWithAttachmentsZh = await recallLastQueuedMessage(
      client,
      SESSION_ID,
      {
        pendingFollowUps: [
          { id: "fu-int-att", text: "stop with file", images: 1, files: 1, interrupt: true },
        ],
        pendingSteering: [],
      },
      "zh",
    );
    expect(interruptWithAttachmentsZh.status).toBe("error");
    if (interruptWithAttachmentsZh.status === "error") {
      expect(interruptWithAttachmentsZh.message).toMatch(/图片和文件附件.*中断.*Web App/);
    }

    expect(server.requests).toHaveLength(0);
    expect(session.followUps.map((f) => f.id)).toEqual(["fu-int", "fu-int-att"]);
  });

  it("resolves locale from PENGUIN_LANG when omitted, while letting an explicit locale override it", async () => {
    const queues = {
      pendingFollowUps: [
        { id: "fu-int", text: "urgent", images: 0, files: 0, interrupt: true as const },
      ],
      pendingSteering: [],
    };

    const defaultEn = await recallLastQueuedMessage(client, SESSION_ID, queues);
    expect(defaultEn.status).toBe("error");
    if (defaultEn.status === "error") {
      expect(defaultEn.message).toMatch(/pending interrupt/i);
    }

    process.env.PENGUIN_LANG = "zh";
    const envZh = await recallLastQueuedMessage(client, SESSION_ID, queues);
    expect(envZh.status).toBe("error");
    if (envZh.status === "error") {
      expect(envZh.message).toMatch(/中断消息/);
    }

    const explicitEn = await recallLastQueuedMessage(client, SESSION_ID, queues, "en");
    expect(explicitEn.status).toBe("error");
    if (explicitEn.status === "error") {
      expect(explicitEn.message).toMatch(/pending interrupt/i);
    }

    expect(server.requests).toHaveLength(0);
  });

  it("recalls a plain-text follow-up via DELETE and withdraws it from the server queue", async () => {
    const session = server.sessions.get(SESSION_ID)!;
    session.followUps.push(
      { id: "fu-1", input: [{ text: "first queued" }] },
      { id: "fu-2", input: [{ text: "second queued" }] },
    );

    const outcome = await recallLastQueuedMessage(client, SESSION_ID, {
      pendingFollowUps: [
        { id: "fu-1", text: "first queued", images: 0, files: 0 },
        { id: "fu-2", text: "second queued", images: 0, files: 0 },
      ],
      pendingSteering: [{ id: "st-1", text: "steer", images: 0, files: 0 }],
    });

    expect(outcome).toEqual({
      status: "recalled",
      kind: "followup",
      id: "fu-2",
      text: "second queued",
    });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({
      method: "DELETE",
      path: `/api/sessions/${SESSION_ID}/follow-ups/fu-2`,
    });
    expect(session.followUps.map((f) => f.id)).toEqual(["fu-1"]);
  });

  it("maps 409 follow_up_started on a plain-text follow-up to already_started", async () => {
    const outcome = await recallLastQueuedMessage(client, SESSION_ID, {
      pendingFollowUps: [{ id: "fu-gone", text: "already running", images: 0, files: 0 }],
      pendingSteering: [],
    });

    expect(outcome).toEqual({ status: "already_started" });
    expect(server.requests).toHaveLength(1);
  });

  it("recalls plain-text steering via DELETE /steer/:id and maps 409 not_pending and 500 errors", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    const responses = [
      new Response(JSON.stringify({ text: "steer text", images: [], files: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
      new Response(
        JSON.stringify({ error: { code: "not_pending", message: "Already delivered." } }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        },
      ),
      new Response(
        JSON.stringify({ error: { code: "internal", message: "Database unavailable." } }),
        {
          status: 500,
          headers: { "content-type": "application/json" },
        },
      ),
    ];

    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", url: String(url) });
      return responses.shift()!;
    });

    const steerQueues = {
      pendingFollowUps: [],
      pendingSteering: [{ id: "st-1", text: "steer text", images: 0, files: 0 }],
    };

    const ok = await recallLastQueuedMessage(client, SESSION_ID, steerQueues);
    expect(ok).toEqual({ status: "recalled", kind: "steer", id: "st-1", text: "steer text" });

    const alreadyStarted = await recallLastQueuedMessage(client, SESSION_ID, steerQueues);
    expect(alreadyStarted).toEqual({ status: "already_started" });

    const failed = await recallLastQueuedMessage(client, SESSION_ID, steerQueues);
    expect(failed.status).toBe("error");
    if (failed.status === "error") {
      expect(failed.message).toContain("Database unavailable.");
    }

    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual({
      method: "DELETE",
      url: expect.stringContaining(`/api/sessions/${SESSION_ID}/steer/st-1`),
    });
  });

  it("merges recalled text ahead of an in-progress draft without losing either", () => {
    expect(mergeRecalledDraft("recalled", "typing now")).toBe("recalled\ntyping now");
    expect(mergeRecalledDraft("recalled", "   ")).toBe("recalled");
    expect(mergeRecalledDraft("   ", "typing now")).toBe("typing now");
  });
});

describe("editDraftInExternalEditor", () => {
  it("reports missing_editor without spawning when $VISUAL and $EDITOR are unset or empty", () => {
    const spawn = vi.fn();

    expect(editDraftInExternalEditor("draft", { env: {}, spawn })).toEqual({
      ok: false,
      reason: "missing_editor",
    });
    expect(
      editDraftInExternalEditor("draft", { env: { VISUAL: '""', EDITOR: "   " }, spawn }),
    ).toEqual({
      ok: false,
      reason: "missing_editor",
    });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("splits quoted editor commands and returns LF-normalized text on exit status 0 while cleaning up", () => {
    expect(splitEditorCommand("\"my editor\" --wait 'arg with space'")).toEqual([
      "my editor",
      "--wait",
      "arg with space",
    ]);

    let tempFile = "";
    let seenCommand = "";
    let seenArgs: readonly string[] = [];

    const result = editDraftInExternalEditor("initial draft", {
      env: { VISUAL: "code --wait" },
      spawn: (command, args) => {
        seenCommand = command;
        seenArgs = args;
        tempFile = args[args.length - 1]!;
        expect(fs.readFileSync(tempFile, "utf8")).toBe("initial draft");
        fs.writeFileSync(tempFile, "line 1\r\nline 2\rline 3", "utf8");
        return spawnResult({ status: 0, signal: null });
      },
    });

    expect(seenCommand).toBe("code");
    expect(seenArgs[0]).toBe("--wait");
    expect(result).toEqual({ ok: true, text: "line 1\nline 2\nline 3" });
    expect(fs.existsSync(path.dirname(tempFile))).toBe(false);
  });

  it.each([
    {
      label: "terminated by signal (status null, signal SIGTERM)",
      returned: spawnResult({ status: null, signal: "SIGTERM" }),
      expectedDetail: /SIGTERM/,
    },
    {
      label: "signaled even if status is 0",
      returned: spawnResult({ status: 0, signal: "SIGINT" }),
      expectedDetail: /SIGINT/,
    },
    {
      label: "non-zero exit code",
      returned: spawnResult({ status: 1, signal: null }),
      expectedDetail: /exit code 1/,
    },
    {
      label: "null exit status without signal or error",
      returned: spawnResult({ status: null, signal: null }),
      expectedDetail: /exited without status/i,
    },
    {
      label: "spawn error",
      returned: spawnResult({
        status: null,
        signal: null,
        error: new Error("spawn missing-editor ENOENT"),
      }),
      expectedDetail: /ENOENT/,
    },
  ])(
    "treats $label as a failure even if the temp file was modified, preserving the caller's draft and cleaning up",
    ({ returned, expectedDetail }) => {
      let tempFile = "";

      const result = editDraftInExternalEditor("keep my draft", {
        env: { EDITOR: "nano" },
        spawn: (_command, args) => {
          tempFile = args[args.length - 1]!;
          // Simulate an editor truncating or corrupting the temp file before dying.
          fs.writeFileSync(tempFile, "", "utf8");
          return returned;
        },
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("failed");
        expect(result.detail).toMatch(expectedDetail);
      }
      expect(fs.existsSync(path.dirname(tempFile))).toBe(false);
    },
  );
});
