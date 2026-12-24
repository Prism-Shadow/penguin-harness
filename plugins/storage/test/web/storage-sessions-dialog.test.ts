// @vitest-environment jsdom
/**
 * Clean up old chats as the person meets it (plugins/storage/src/web/storage-sessions-dialog.tsx),
 * against the fetch fake answering the storage list and the batch delete. What goes here is gone
 * for good, so:
 *
 * - Given a chat used after the list was read, the delete says when that was, and the message says
 *   the chat was kept.
 * - Given a server too old to say when it read the list, the page says so and Delete is off.
 * - Given many chats, the page waits for the answer far longer than for any other call: the server
 *   goes through them one by one, and giving up would report a failure while it goes on deleting.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { StorageSessionRow, StorageUsage } from "../../src/types";
import { formatSize } from "../../src/web/storage-format";
import { StorageSessionsDialog } from "../../src/web/storage-sessions-dialog";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { S } from "../../src/web/strings";
import { apiSocket } from "@prismshadow/penguin-web/test/socket-stand-in";
import {
  button,
  click,
  dialogs,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("@prismshadow/penguin-ui", async (original) => ({
  ...(await original<typeof import("@prismshadow/penguin-ui")>()),
  toastSuccess: (text: string) => toasts.push(text),
}));

const MB = 1024 ** 2;
const AS_OF = "2026-10-05T12:00:00.000Z";
const DELETE = "/api/me/archived-sessions/delete";

const row = (n: number): StorageSessionRow => ({
  sessionId: `s-${n}`,
  projectId: "p",
  projectName: "Docs",
  agentId: "a",
  agentName: "Writer",
  title: `Chat ${n}`,
  createdAt: "2026-09-01T00:00:00.000Z",
  lastActiveAt: "2026-09-02T00:00:00.000Z",
  archived: true,
  running: false,
  traceBytes: MB,
});
const rowsOf = (count: number) => Array.from({ length: count }, (_, n) => row(n));

let fetch: FakeFetch;
/** Used since they were listed: the fake server keeps them. */
let usedAgain: string[] = [];
/** The server doesn't say when it read the list. */
let oldServer = false;

async function open(rows: StorageSessionRow[]) {
  fetch = stubFetch((request) => {
    if (request.path === "/api/me/storage/sessions") {
      return json({
        sessions: rows,
        total: rows.length,
        totalBytes: 0,
        truncated: false,
        ...(oldServer ? {} : { asOf: AS_OF }),
      });
    }
    if (request.path === DELETE) {
      const ids = (request.body as { sessionIds: string[] }).sessionIds;
      const kept = ids.filter((id) => usedAgain.includes(id));
      return json({
        done: ids.length - kept.length,
        missing: [],
        ...(kept.length > 0 ? { kept } : {}),
      });
    }
    return apiError(404, "not_found");
  });
  await mount(
    h(
      LocaleProvider,
      null,
      h(StorageSessionsDialog, {
        preset: "old",
        usage: { projects: [] } as unknown as StorageUsage,
        onClose: () => undefined,
        onDeleted: () => undefined,
      }),
    ),
  );
  // Clean up old chats opens with everything chosen.
  await waitFor(() => dialogs()[0]!.textContent!.includes(selected(rows.length)));
}

const selected = (n: number) => S.storage.selected(n, formatSize(n * MB));
const pressDelete = () => click(button(S.storage.delete));
const confirmDelete = () =>
  click(
    [...dialogs().at(-1)!.querySelectorAll("button")].find(
      (b) => b.textContent === S.storage.delete,
    )!,
  );
const deletes = () =>
  fetch.requests
    .filter((r) => r.path === DELETE)
    .map((r) => r.body as { sessionIds: string[]; until?: string });

afterEach(async () => {
  await unmountAll();
  toasts.length = 0;
  usedAgain = [];
  oldServer = false;
});

describe("Clean up old chats", () => {
  it("sends when the list was read, and says which chats were used since and kept", async () => {
    await open(rowsOf(3));
    usedAgain = ["s-1"];
    await pressDelete();
    await confirmDelete();
    await waitFor(() => toasts.length > 0);
    expect(deletes()).toEqual([{ sessionIds: ["s-0", "s-1", "s-2"], until: AS_OF }]);
    expect(toasts).toEqual([S.storage.chats.deleted(2, 1)]);
  });

  it("deletes nothing on a server that doesn't say when it read the list, and says so", async () => {
    oldServer = true;
    await open(rowsOf(2));
    expect(dialogs()[0]!.textContent).toContain(S.storage.chats.oldServer);
    expect((button(S.storage.delete) as HTMLButtonElement).disabled).toBe(true);
  });

  it("waits for the answer to a delete of many chats", async () => {
    const call = vi.spyOn(apiSocket, "call");
    await open(rowsOf(45));
    await pressDelete();
    await confirmDelete();
    await waitFor(() => toasts.length > 0);
    const [, , options] = call.mock.calls.find(([, path]) => path === DELETE)!;
    expect(options).toMatchObject({ answerTimeoutMs: 30 * 60_000 });
    expect(toasts).toEqual([S.storage.chats.deleted(45, 0)]);
    call.mockRestore();
  });
});
