/**
 * Given legacy Workflows with state/history, conversion publishes only renamed copies,
 * preserves originals and state, and keeps every recorded version as a converted copy.
 * Given an interrupted publication, retry resumes; a completed migration keeps later edits.
 * Given a conflicting destination or corrupt history, refusal leaves the originals intact.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { agentDir, workbenchDataDir } from "@prismshadow/penguin-core";
import {
  acquireAgentStateLease,
  convertWorkflows,
  getWorkbenchSlotSeq,
  whileAgentMigrationHeld,
  withAgentStateAccess,
  withWorkbenchSlot,
} from "../src/workbenches/migrate.js";
import { readFolder, recoverInterruptedRestore } from "../src/workbenches/store.js";
import { writeDeleteIntent } from "../src/workbenches/fs-lock.js";
import {
  disposeWorkbenchStream,
  sweepPendingWorkbenchDeletes,
} from "../src/workbenches/service.js";

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-migration-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});
async function legacy() {
  const old = path.join(dir, "workflows", "desk");
  await fs.mkdir(path.join(old, "ui"), { recursive: true });
  await fs.writeFile(
    path.join(old, "package.json"),
    JSON.stringify({
      name: "Desk",
      penguin: {
        modules: [
          {
            name: "Workflow",
            requires: { host: { iface: "@prismshadow/penguin-server#WorkflowHost", from: "Host" } },
          },
        ],
      },
    }),
  );
  await fs.writeFile(
    path.join(old, "index.ts"),
    'import type { WorkflowPackage } from "@prismshadow/penguin-server/plugin"; export default {modules:{Workflow:{}}} satisfies WorkflowPackage;',
  );
  await fs.writeFile(
    path.join(old, "ui/index.html"),
    '<link href="/workflow-ui.css"><div class="wf-card" style="color:var(--wf-fg)">Desk</div>',
  );
  await fs.writeFile(path.join(old, "state.json"), '{"note":"Workflow","count":7}');
  const folder = (await readFolder(old, "desk"))!;
  const history = path.join(dir, "workflows-history/desk");
  await fs.mkdir(history, { recursive: true });
  await fs.cp(old, path.join(history, folder.revision), { recursive: true });
  await fs.writeFile(
    path.join(history, "versions.json"),
    JSON.stringify([
      {
        revision: folder.revision,
        uiRev: folder.uiRev,
        files: folder.files,
        name: "Desk",
        version: null,
        savedAt: "2026-10-01T00:00:00Z",
      },
    ]),
  );
  return old;
}
describe("one-time Workbench migration", () => {
  it("converts code and history while preserving data and recoverable originals", async () => {
    const old = await legacy();
    const original = await fs.readFile(path.join(old, "index.ts"), "utf8");
    await convertWorkflows(dir);
    const current = path.join(dir, "workbenches/desk");
    expect(await fs.readFile(path.join(current, "index.ts"), "utf8")).toContain("WorkbenchPackage");
    expect(await fs.readFile(path.join(current, "ui/index.html"), "utf8")).toContain("--wb-fg");
    expect(JSON.parse(await fs.readFile(path.join(current, "state.json"), "utf8"))).toEqual({
      note: "Workflow",
      count: 7,
    });
    expect(
      await fs.readFile(
        path.join(dir, ".workbench-migration/backup/workflows/desk/index.ts"),
        "utf8",
      ),
    ).toBe(original);
    await expect(fs.stat(old)).rejects.toMatchObject({ code: "ENOENT" });
    const history = path.join(dir, "workbenches-history/desk");
    const [version] = JSON.parse(await fs.readFile(path.join(history, "versions.json"), "utf8"));
    expect(version.revision).toBe((await readFolder(current, "desk"))!.revision);
    // The recorded copy is the converted code under its new revision: what the move into
    // Agent State imports as a version.
    const copy = (await readFolder(path.join(history, version.revision), "desk"))!;
    expect(copy.revision).toBe(version.revision);
    expect(await fs.readFile(path.join(copy.dir, "index.ts"), "utf8")).toContain(
      "WorkbenchPackage",
    );
  });
  it("resumes publication after interruption and never repeats a completed conversion", async () => {
    await legacy();
    await convertWorkflows(dir);
    const journal = path.join(dir, ".workbench-migration");
    await fs.unlink(path.join(journal, "complete"));
    await fs.rename(
      path.join(dir, "workbenches-history"),
      path.join(journal, "staged/workbenches-history"),
    );
    await convertWorkflows(dir);
    await fs.writeFile(path.join(dir, "workbenches/desk/index.ts"), "user's later edit");
    await convertWorkflows(dir);
    expect(await fs.readFile(path.join(dir, "workbenches/desk/index.ts"), "utf8")).toBe(
      "user's later edit",
    );
    expect(await fs.stat(path.join(dir, "workbenches-history/desk/versions.json"))).toBeTruthy();
  });
  it("refuses a destination conflict without overwriting either tree", async () => {
    const old = await legacy();
    await fs.mkdir(path.join(dir, "workbenches"));
    await fs.writeFile(path.join(dir, "workbenches/mine"), "keep");
    await expect(convertWorkflows(dir)).rejects.toThrow("already exists");
    expect(await fs.readFile(path.join(dir, "workbenches/mine"), "utf8")).toBe("keep");
    expect(await fs.readFile(path.join(old, "index.ts"), "utf8")).toContain("WorkflowPackage");
  });
  it("rejects corrupt history before publishing any renamed files", async () => {
    const old = await legacy();
    await fs.writeFile(
      path.join(dir, "workflows-history/desk/versions.json"),
      JSON.stringify([{ revision: "../../outside" }]),
    );
    await expect(convertWorkflows(dir)).rejects.toThrow("Invalid workbench history");
    expect(await fs.stat(old)).toBeTruthy();
    await expect(fs.stat(path.join(dir, "workbenches"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("retains live ancestor admission tokens across completed nested scopes and notifies stream leases on exclusive hold (R7 #3/#4)", async () => {
    let exclusiveDone = false;
    let leaseCanceled = false;
    let continuationPromise!: Promise<string>;
    let releaseContinuation!: () => void;
    const waitContinuation = new Promise<void>((r) => {
      releaseContinuation = r;
    });

    await withAgentStateAccess(dir, async () => {
      // Inner child scope schedules a continuation and exits while outer is still alive.
      await withAgentStateAccess(dir, async () => {
        continuationPromise = waitContinuation.then(() =>
          withAgentStateAccess(dir, async () => "reentered"),
        );
      });
      // Exclusive hold begins waiting now while outer is live.
      const exclusivePromise = whileAgentMigrationHeld(dir, async () => {
        exclusiveDone = true;
      });
      // Release the continuation: it must see the still-live outer ancestor token and NOT deadlock.
      releaseContinuation();
      expect(await continuationPromise).toBe("reentered");
      expect(exclusiveDone).toBe(false);
      // Acquire a cancelable stream lease while exclusive hold is draining: must cancel & release.
      const lease = acquireAgentStateLease(dir, () => {
        leaseCanceled = true;
        lease.release();
      });
      void exclusivePromise;
    });

    // Give exclusive hold a turn to finish after outer released.
    await new Promise((r) => setTimeout(r, 30));
    expect(leaseCanceled).toBe(true);
    expect(exclusiveDone).toBe(true);
  });

  it("allows stream lease.run() cleanup to re-enter withAgentStateAccess during forced drain without deadlock (R7 Major #1)", async () => {
    let exclusiveDone = false;
    let cleanupRan = false;
    let lease!: ReturnType<typeof acquireAgentStateLease>;

    await withAgentStateAccess(dir, async () => {
      lease = acquireAgentStateLease(dir, () => {
        void lease.run(async () => {
          await withAgentStateAccess(dir, async () => {
            cleanupRan = true;
          });
          lease.release();
        });
      });
    });

    await whileAgentMigrationHeld(dir, async () => {
      exclusiveDone = true;
    });

    expect(cleanupRan).toBe(true);
    expect(exclusiveDone).toBe(true);
  });

  it("recovers an interrupted restore from .restore-preserved-* manifest before reading package.json (R7 Major #8)", async () => {
    const wbDir = path.join(dir, "wb-crash");
    const aside = path.join(wbDir, ".restore-preserved-crash1");
    await fs.mkdir(aside, { recursive: true });
    await fs.writeFile(
      path.join(aside, "0"),
      JSON.stringify({ name: "recovered-wb", version: "1.0.0" }),
    );
    await fs.writeFile(path.join(aside, "1"), "export default {};\n");
    await fs.writeFile(path.join(wbDir, "partial.ts"), "partial incoming\n");
    await fs.writeFile(
      path.join(aside, ".manifest.json"),
      JSON.stringify({
        version: 1,
        phase: "installing",
        moved: [
          { rel: "package.json", backup: "0" },
          { rel: "index.ts", backup: "1" },
        ],
        incoming: ["partial.ts"],
      }),
    );

    const recovered = await readFolder(wbDir, "wb-crash");
    expect(recovered).not.toBeNull();
    expect(recovered!.pkg.name).toBe("recovered-wb");
    expect(recovered!.files).toEqual(["index.ts", "package.json"]);
    await expect(fs.stat(path.join(wbDir, "partial.ts"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.stat(aside)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("serializes two concurrent recoverInterruptedRestore callers on the same installing manifest without losing originals (R9 Server Major #2)", async () => {
    const wbDir = path.join(dir, "wb-race");
    const aside = path.join(wbDir, ".restore-preserved-race1");
    await fs.mkdir(aside, { recursive: true });
    await fs.writeFile(
      path.join(aside, "0"),
      JSON.stringify({ name: "race-safe-wb", version: "1.0.0" }),
    );
    await fs.writeFile(path.join(wbDir, "package.json"), JSON.stringify({ name: "incoming" }));
    await fs.writeFile(
      path.join(aside, ".manifest.json"),
      JSON.stringify({
        version: 1,
        phase: "installing",
        moved: [{ rel: "package.json", backup: "0" }],
        incoming: ["package.json"],
      }),
    );

    await Promise.all([recoverInterruptedRestore(wbDir), recoverInterruptedRestore(wbDir)]);
    const recovered = await readFolder(wbDir, "wb-race", { readOnly: true });
    expect(recovered).not.toBeNull();
    expect(recovered!.pkg.name).toBe("race-safe-wb");
    await expect(fs.stat(aside)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("fails closed on a corrupt restore manifest and keeps readOnly discovery side-effect free (R9 Server Majors #2, #4)", async () => {
    const wbDir = path.join(dir, "wb-corrupt");
    const aside = path.join(wbDir, ".restore-preserved-bad1");
    await fs.mkdir(aside, { recursive: true });
    await fs.writeFile(path.join(wbDir, "package.json"), JSON.stringify({ name: "live" }));
    await fs.writeFile(path.join(aside, ".manifest.json"), "null");

    // readOnly discovery does NOT mutate disk or run destructive recovery.
    const ro = await readFolder(wbDir, "wb-corrupt", { readOnly: true });
    expect(ro?.pkg.name).toBe("live");
    await expect(fs.stat(aside)).resolves.toBeDefined();

    // Recovery fails closed on invalid manifest instead of silently skipping.
    await expect(recoverInterruptedRestore(wbDir)).rejects.toThrow(/corrupt restore manifest/);
  });

  it("sweeps durable DELETE intents (deleting rolls forward aux cleanup; aborting restores staged dir) (R9 Server Major #5)", async () => {
    const root = dir;
    const projectId = "p1";
    const agentId = "a1";
    const agentPath = agentDir(root, projectId, agentId);
    const wbBase = path.join(agentPath, "agent_state", "workbenches");
    await fs.mkdir(wbBase, { recursive: true });

    // 1. Aborting intent restores staged folder back to live name.
    const abortTrash = ".deleting-wb-abort-deadbeef.penguin-tmp";
    await fs.mkdir(path.join(wbBase, abortTrash), { recursive: true });
    await fs.writeFile(
      path.join(wbBase, abortTrash, "package.json"),
      JSON.stringify({ name: "aborted-wb" }),
    );
    await writeDeleteIntent(agentPath, {
      version: 1,
      id: "wb-abort",
      trashName: abortTrash,
      phase: "aborting",
    });

    // 2. Deleting intent removes staged folder and auxiliary data dir.
    const delTrash = ".deleting-wb-del-cafebabe.penguin-tmp";
    await fs.mkdir(path.join(wbBase, delTrash), { recursive: true });
    const auxData = workbenchDataDir(root, projectId, agentId, "wb-del");
    await fs.mkdir(auxData, { recursive: true });
    await fs.writeFile(path.join(auxData, "state.json"), "{}");
    await writeDeleteIntent(agentPath, {
      version: 1,
      id: "wb-del",
      trashName: delTrash,
      phase: "deleting",
    });

    await sweepPendingWorkbenchDeletes(root, projectId, agentId);

    const restored = await readFolder(path.join(wbBase, "wb-abort"), "wb-abort", {
      readOnly: true,
    });
    expect(restored?.pkg.name).toBe("aborted-wb");
    await expect(fs.stat(path.join(wbBase, abortTrash))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.stat(path.join(wbBase, delTrash))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(fs.stat(auxData)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("advances shared workbench slot sequence across all publishers and disposes plain streams cleanly (R9 Majors #6, #9)", async () => {
    const seqBefore = getWorkbenchSlotSeq(dir, "wb1");
    let seqInside = 0;
    await withWorkbenchSlot(dir, "wb1", async () => {
      seqInside = getWorkbenchSlotSeq(dir, "wb1");
    });
    expect(seqInside).toBeGreaterThan(seqBefore);
    expect(getWorkbenchSlotSeq(dir, "wb1")).toBe(0);

    let returned = false;
    const plainStream: AsyncIterable<string> = {
      [Symbol.asyncIterator]() {
        return {
          next: () => new Promise(() => {}),
          return: async () => {
            returned = true;
            return { done: true as const, value: undefined };
          },
        };
      },
    };
    await disposeWorkbenchStream(plainStream);
    expect(returned).toBe(true);
  });

  it("migrates multiple legacy workbenches with history without cross-workbench preemption (R10 Major #1)", async () => {
    for (const id of ["alpha", "beta"]) {
      const oldDir = path.join(dir, "workflows", id);
      await fs.mkdir(oldDir, { recursive: true });
      await fs.writeFile(path.join(oldDir, "package.json"), JSON.stringify({ name: `WB ${id}` }));
      await fs.writeFile(path.join(oldDir, "index.ts"), `export const id = "${id}";\n`);
      const folder = (await readFolder(oldDir, id))!;
      const histDir = path.join(dir, "workflows-history", id);
      await fs.mkdir(histDir, { recursive: true });
      await fs.cp(oldDir, path.join(histDir, folder.revision), { recursive: true });
      await fs.writeFile(
        path.join(histDir, "versions.json"),
        JSON.stringify([
          {
            revision: folder.revision,
            uiRev: folder.uiRev,
            files: folder.files,
            name: `WB ${id}`,
            version: null,
            savedAt: "2026-10-01T00:00:00Z",
          },
        ]),
      );
    }

    await convertWorkflows(dir);

    const alpha = await readFolder(path.join(dir, "workbenches", "alpha"), "alpha", {
      readOnly: true,
    });
    const beta = await readFolder(path.join(dir, "workbenches", "beta"), "beta", {
      readOnly: true,
    });
    expect(alpha?.pkg.name).toBe("WB alpha");
    expect(beta?.pkg.name).toBe("WB beta");
  });
});
