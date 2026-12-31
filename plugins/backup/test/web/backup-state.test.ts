/**
 * The restore behind Settings › Storage & backup (plugins/backup/src/web/backup-state.ts),
 * driven through the real endpoint wrappers against the fetch fake, over real backup files.
 *
 * - Given a file that is not a backup, it is refused in place and nothing is sent.
 * - Given a backup of Agents none of which is here, the plan offers no Replace choice, and
 *   confirming adds them and leaves the card's result line: what was added and what is left to do.
 * - Given an Agent already here, it is kept unless Replace is chosen; chosen, the restore sends
 *   it with Replace and the line says it was replaced.
 * - Given a file of several parts, all are restored unless one is left out: the plan is then asked for
 *   the parts that are left, nothing can be confirmed until it is there, and only they are sent. A
 *   part left out can be taken in again. The newest choice's plan counts, whichever answers last.
 */
// The face's host first: the page calls the app's `apiFetch`.
import "@prismshadow/penguin-web/test/plugin-host";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hasExisting } from "../../src/restore-driver";
import { createBackupPageStore } from "../../src/web/backup-state";
import { json, stubFetch, type FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { backupEntries, tempDir, writeBackupFile } from "../helpers/backup-file";

let dir: string;
let fetch: FakeFetch;
/** The Agents the fake server already has. */
let here: string[];

async function backupOf(agents: string[]): Promise<File> {
  const file = path.join(dir, "agents.tar.gz");
  await writeBackupFile(
    file,
    backupEntries(
      ["agent-state"],
      agents.flatMap((id) => [
        {
          name: `agent-state/alpha/${id}.json`,
          body: JSON.stringify({
            projectId: "alpha",
            agentId: id,
            name: `Agent ${id}`,
            vaultKeys: ["KEY"],
          }),
        },
        { name: `agent-state/alpha/${id}.zip`, body: new Uint8Array([0x50, 0x4b, 3, 4]) },
      ]),
    ),
  );
  return new File([await fs.readFile(file)], "PenguinHarness-agent-state.tar.gz");
}

beforeEach(async () => {
  dir = await tempDir();
  here = [];
  fetch = stubFetch((request) => {
    if (request.path === "/api/version") return json({ version: "0.2.22" });
    if (request.path === "/api/admin/backup/restore/plan") {
      const body = request.body as {
        agents: Array<{ projectId: string; agentId: string; name: string }>;
      };
      return json({
        agents: body.agents.map((a) => ({
          ...a,
          action: here.includes(a.agentId) ? "replace" : "add",
        })),
      });
    }
    if (request.path === "/api/admin/backup/restore/agent-state") {
      const body = request.body as {
        agent: { projectId: string; agentId: string };
        replace: boolean;
      };
      return json({
        result: body.replace ? "replaced" : "added",
        todo: [{ kind: "vault", projectId: "alpha", agentId: body.agent.agentId, keys: ["KEY"] }],
      });
    }
    return json({ error: { code: "not_found", message: "not found" } }, 404);
  });
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const restoreCalls = () =>
  fetch.requests.filter((r) => r.path === "/api/admin/backup/restore/agent-state");

describe("the Backup & move restore", () => {
  it("refuses a file that is not a backup and sends nothing", async () => {
    const store = createBackupPageStore();
    await store.getState().open(new File(["plain text"], "notes.tar.gz"));
    expect(store.getState().run).toMatchObject({ phase: "refused", problem: "not_a_backup" });
    expect(fetch.requests).toEqual([]);
  });

  it("adds Agents that are not here and leaves the result line", async () => {
    const store = createBackupPageStore();
    await store.getState().open(await backupOf(["writer", "coder"]));
    const run = store.getState().run!;
    expect(run.phase).toBe("plan");
    expect(hasExisting(run.plan!)).toBe(false);

    await store.getState().confirm();
    expect(store.getState().run).toBeNull();
    const line = store.getState().result!;
    expect(line.result.added.agents).toBe(2);
    expect(line.result.todo.map((t) => t.kind)).toEqual(["vault", "vault"]);
    expect(line.agentName("alpha", "writer")).toBe("Agent writer");
  });

  it("keeps an Agent that is here unless Replace is chosen", async () => {
    here = ["writer"];
    const kept = createBackupPageStore();
    await kept.getState().open(await backupOf(["writer"]));
    expect(hasExisting(kept.getState().run!.plan!)).toBe(true);
    await kept.getState().confirm();
    expect(restoreCalls()).toEqual([]);
    expect(kept.getState().result!.result.skipped).toEqual([
      { part: "agent-state", name: "Agent writer", reason: "present" },
    ]);

    const replaced = createBackupPageStore();
    await replaced.getState().open(await backupOf(["writer"]));
    replaced.getState().setReplace(true);
    await replaced.getState().confirm();
    expect(restoreCalls().map((r) => (r.body as { replace: boolean }).replace)).toEqual([true]);
    expect(replaced.getState().result!.result.replaced.agents).toBe(1);
  });

  it("restores only the parts still ticked, by a plan made for them", async () => {
    const file = path.join(dir, "two.tar.gz");
    await writeBackupFile(
      file,
      backupEntries(
        ["projects", "agent-state"],
        [
          {
            name: "projects/alpha/project.json",
            body: JSON.stringify({ id: "alpha", name: "Alpha", ownerId: "admin", keys: [] }),
          },
          { name: "projects/alpha/config.toml", body: "" },
          {
            name: "agent-state/alpha/writer.json",
            body: JSON.stringify({
              projectId: "alpha",
              agentId: "writer",
              name: "Agent writer",
              vaultKeys: [],
            }),
          },
          { name: "agent-state/alpha/writer.zip", body: new Uint8Array([0x50, 0x4b, 3, 4]) },
        ],
      ),
    );
    const store = createBackupPageStore();
    await store.getState().open(new File([await fs.readFile(file)], "two.tar.gz"));
    const run = () => store.getState().run!;
    const plans = () =>
      fetch.requests
        .filter((r) => r.path.endsWith("/restore/plan"))
        .map((r) => Object.keys(r.body as object));
    expect(run().scanned!.parts).toEqual(["projects", "agent-state"]);

    const none = store.getState().setParts([]);
    const agents = store.getState().setParts(["agent-state"]);
    expect(run().planning).toBe(true);
    // Until the new plan is there, the dialog goes on saying what the last one, for no part, said.
    expect(run().planned!.parts).toEqual([]);
    await store.getState().confirm();
    expect(run().phase).toBe("plan");
    await Promise.all([none, agents]);
    expect(run()).toMatchObject({ planning: false, scanned: { parts: ["agent-state"] } });
    expect(run().planned!.parts).toEqual(["agent-state"]);
    expect(plans()).toEqual([["projects", "agents"], ["agents"]]);
    expect(run().whole!.parts).toEqual(["projects", "agent-state"]);

    await store.getState().confirm();
    expect(restoreCalls()).toHaveLength(1);
    expect(fetch.requests.some((r) => r.path.endsWith("/restore/projects"))).toBe(false);
    expect(store.getState().result!.result.added).toMatchObject({ projects: 0, agents: 1 });
  });
});
