/**
 * `SessionInfo.unsaved`, its user-channel event `session_unsaved`, and what the server keeps while
 * the disk refuses a Session's Trace. The runtime here is a fake around a real Trace writer whose
 * date folder cannot be made (a file is in its place) and then can.
 *
 * - While a record waits, the single GET and the list row say so, the Project's users are told
 *   once, and a stranger hears nothing.
 * - Once the folder can be made, the record lands, the row and an event say it is over, and the
 *   Session's own channel is told to read all of the history again.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { assistantText } from "@prismshadow/amsp/records";
import { Writer } from "@prismshadow/penguin-core";
import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import type { ServerEvent, SessionResponse, SessionsResponse } from "../src/api/types.js";
import { adoptSession, fakeSession, uniqueSessionId } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "owner-default_project";

let t: TestApp;
let api: ReturnType<typeof apiClient>;
let tracesDir: string;

beforeAll(async () => {
  tracesDir = await mkdtemp(join(tmpdir(), "penguin-unsaved-"));
  t = await createTestApp();
  api = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
  await provisionUser(t.app, "stranger");
});
afterAll(async () => {
  await t.cleanup();
  await rm(tracesDir, { recursive: true, force: true });
});

/** The server events a channel publishes from now on. */
function heard(channel: string): ServerEvent[] {
  const events: ServerEvent[] = [];
  t.deps.channels.get(channel).subscribe((evt) => {
    if (evt.event === "server_event") events.push(JSON.parse(evt.data) as ServerEvent);
  });
  return events;
}

it("says that a Session is not being saved, and that it is again", async () => {
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  const sessionId = uniqueSessionId();
  const writer = new Writer({ tracesDir, sessionId, date: new Date(2026, 0, 9) });
  const runtime = fakeSession(sessionId, {
    unsavedTrace: () => writer.unsaved(),
    onUnsavedTrace: (listener) => writer.onUnsavedChange(listener),
  });
  adoptSession(t.deps, runtime, { projectId: PROJECT });
  const [owner, stranger] = [heard(userChannelKey("owner")), heard(userChannelKey("stranger"))];
  const own = heard(sessionId);
  const notices = () => owner.filter((e) => e.type === "session_unsaved");
  const single = async () =>
    ((await (await api.get(`/api/sessions/${sessionId}`)).json()) as SessionResponse).session;

  const folder = join(tracesDir, "2026-01-09");
  await writeFile(folder, "a file where the date folder goes");
  await writer.write(assistantText("the answer"));
  await writer.write(assistantText("and its end"));
  const unsaved = { reason: "other", since: writer.unsaved()!.since };
  expect((await single()).unsaved).toEqual(unsaved);
  const list = await api.get(`/api/projects/${PROJECT}/agents/default_agent/sessions`);
  const rows = ((await list.json()) as SessionsResponse).sessions;
  expect(rows.find((row) => row.sessionId === sessionId)?.unsaved).toEqual(unsaved);
  expect(notices()).toEqual([{ type: "session_unsaved", sessionId, unsaved }]);
  expect(own).toEqual([]);

  await rm(folder);
  expect(await writer.saveUnsaved()).toBe(true);
  expect(await readFile(writer.currentPath(), "utf8")).toMatch(/the answer.*\n.*and its end.*\n$/);
  expect("unsaved" in (await single())).toBe(false);
  expect(notices().at(-1)).toEqual({ type: "session_unsaved", sessionId, unsaved: null });
  expect(own).toEqual([{ type: "resync_required", filled: true }]);
  expect(stranger).toEqual([]);
});
