/**
 * Cancelling a plugin install midway (05 「安装从不卡住 › 中途取消」), through the installed-plugins
 * routes:
 *
 * - Given an install whose package is downloading on a machine without npm, when an admin cancels
 *   its run, the download is aborted, the stream ends with 409 `install_cancelled` after the log
 *   says it was cancelled and what was undone (the staged download), and nothing of the package
 *   is in the plugin library; installing it again then lands.
 * - Given an upgrade of an installed package whose install script npm is running (a real npm, a
 *   real script it started), when the admin cancels its run, npm and the script are stopped, the
 *   install answers 409 `install_cancelled`, the plugin library's folder is byte for byte as it
 *   was — the old version installed, no new archive, no half-installed files — and installing the
 *   new version again lands.
 * - A cancel that names no install under way answers 404 `install_not_found`; a member may not
 *   cancel; a malformed run id is refused before anything installs.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InstalledPluginsResponse, PluginLibraryResponse } from "../src/api/types.js";
import { OFFICIAL_REGISTRY } from "@prismshadow/penguin-library-plugin/direct-install";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { fakeFetch, jsonResponse, type FetchFake } from "./fixtures/fetch.js";
import { integrityOf, packageTarball } from "./fixtures/npm-tarball.js";
import { contentTable } from "./plugin-fixtures.js";
import { apiClient, createTestApp, loginAdmin, provisionUser, type TestApp } from "./helpers.js";

type Files = Record<string, string | Uint8Array>;

const apps: TestApp[] = [];
const dirs: string[] = [];
const savedEnv = new Map<string, string | undefined>();
afterEach(async () => {
  for (const app of apps.splice(0)) await app.cleanup();
  await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
  vi.unstubAllGlobals();
});

/** A built plugin of Skills, `@acme/notes` at `version`, as the files of its package directory. */
const notes = (version: string, manifest: Record<string, unknown> = {}): Files => ({
  "package.json": JSON.stringify({ name: "@acme/notes", version, ...manifest }),
  "ifaces.json": contentTable("@acme/notes", { card: { title: "Notes" }, skills: ["notes"] }),
  "skills/notes/SKILL.md": `---\nname: notes\ndescription: Take notes.\nversion: 2026.12.15.1\n---\n\nBody.\n`,
});

const zip = (files: Files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v]),
      ),
    ),
  ).toString("base64");

/** The `event:`/`data:` pairs of an SSE answer, in order. */
const parseSSE = (text: string) =>
  text
    .split("\n\n")
    .filter((block) => block.trim() !== "")
    .map((block) => ({
      event: block
        .split("\n")
        .find((line) => line.startsWith("event:"))!
        .slice("event:".length)
        .trim(),
      data: block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trim())
        .join("\n"),
    }));

/** Every entry under `dir` (relative, POSIX) with a digest of its bytes; directories as "dir". */
async function treeOf(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (at: string, rel: string) => {
    for (const entry of await fs.readdir(at, { withFileTypes: true })) {
      const child = rel === "" ? entry.name : `${rel}/${entry.name}`;
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) {
        out[child] = "dir";
        await walk(full, child);
      } else if (entry.isSymbolicLink()) {
        out[child] = `-> ${await fs.readlink(full)}`;
      } else {
        out[child] = createHash("sha256")
          .update(await fs.readFile(full))
          .digest("hex");
      }
    }
  };
  await walk(dir, "");
  return out;
}

/** Whether a process still runs; a zombie (exited, not yet reaped) counts as gone. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2)[0] !== "Z";
    } catch {
      return false;
    }
  }
  return true;
}

const library = async (admin: ReturnType<typeof apiClient>) =>
  ((await (await admin.get("/api/plugins")).json()) as PluginLibraryResponse).groups.flatMap(
    (g) => g.plugins,
  );

describe("cancelling a download", () => {
  /**
   * A registry with `@acme/notes` 1.0.0. While `stall` is set its tarball answers one chunk and
   * then nothing, and records when the server stops reading it.
   */
  function registry() {
    const bytes = packageTarball(notes("1.0.0"));
    const tarballUrl = `${OFFICIAL_REGISTRY}/@acme/notes/-/notes-1.0.0.tgz`;
    const state = { stall: true, started: false, aborted: false };
    const fake: FetchFake = fakeFetch((call) => {
      if (call.url === `${OFFICIAL_REGISTRY}/@acme%2fnotes`) {
        return jsonResponse({
          name: "@acme/notes",
          "dist-tags": { latest: "1.0.0" },
          versions: {
            "1.0.0": {
              name: "@acme/notes",
              version: "1.0.0",
              dist: { tarball: tarballUrl, integrity: integrityOf(bytes) },
            },
          },
        });
      }
      if (call.url === tarballUrl) {
        if (!state.stall) return new Response(bytes);
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              state.started = true;
              controller.enqueue(bytes.slice(0, 64));
            },
            cancel() {
              state.aborted = true;
            },
          }),
          { headers: { "content-length": String(bytes.byteLength) } },
        );
      }
      throw new TypeError("fetch failed");
    });
    return { fake, state };
  }

  it("aborts the download, ends the install as cancelled, leaves nothing, and a second install lands", async () => {
    const { fake, state } = registry();
    const t = await createTestApp({
      pluginPackages: new NpmPluginPackages({
        locate: () => ({ found: false, notes: ["no npm on this machine"] }),
        npm: async () => {
          throw new Error("npm must not run");
        },
        fetch: () => fake.fetch,
      }),
    });
    apps.push(t);
    const { cookie } = await loginAdmin(t.app);
    const admin = apiClient(t.app, cookie);
    const prefix = path.join(t.root, "plugins");
    const stream = (run: string) =>
      t.app.request("/api/projects/default_project/plugins/installed", {
        method: "POST",
        headers: { cookie, "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ specifier: "@acme/notes", run }),
      });

    const res = await stream("run-download-0001");
    await vi.waitFor(() => expect(state.started).toBe(true), { timeout: 10_000 });
    const cancel = await admin.delete(
      "/api/projects/default_project/plugins/installed/runs/run-download-0001",
    );
    expect(cancel.status).toBe(202);
    expect(await cancel.json()).toEqual({ state: "cancelling" });

    const events = parseSSE(await res.text());
    expect(state.aborted).toBe(true);
    expect(JSON.parse(events.find((e) => e.event === "run")!.data)).toEqual({
      id: "run-download-0001",
      cancellable: true,
    });
    expect(events.at(-1)!.event).toBe("error");
    expect(JSON.parse(events.at(-1)!.data)).toMatchObject({
      status: 409,
      code: "install_cancelled",
    });
    const lines = events
      .filter((e) => e.event === "log")
      .map((e) => (JSON.parse(e.data) as { line: string }).line);
    // The log says it was cancelled, then what putting the library back undid: the staged
    // download the cancel cut short.
    expect(lines.at(-2)).toBe("Cancelled: stopped the install and every process it had started.");
    expect(lines.at(-1)).toMatch(/^Put back 1 other entry of the plugin library/);
    expect(existsSync(path.join(prefix, "node_modules", "@acme", "notes"))).toBe(false);
    expect(existsSync(path.join(prefix, ".install"))).toBe(false);
    expect((await library(admin)).some((p) => p.package === "@acme/notes")).toBe(false);
    // The run is over: cancelling it again finds nothing.
    expect(
      (await admin.delete("/api/projects/default_project/plugins/installed/runs/run-download-0001"))
        .status,
    ).toBe(404);

    state.stall = false;
    const again = parseSSE(await (await stream("run-download-0002")).text());
    expect(again.at(-1)!.event).toBe("result");
    expect((JSON.parse(again.at(-1)!.data) as InstalledPluginsResponse).installed).toMatchObject({
      name: "@acme/notes",
      version: "1.0.0",
    });
    expect((await library(admin)).some((p) => p.package === "@acme/notes")).toBe(true);
  }, 60_000);
});

describe("cancelling an upgrade while npm runs the package's install script", () => {
  it(
    "stops npm and the script, keeps the old version byte for byte, and a second upgrade lands",
    { timeout: 180_000 },
    async () => {
      const work = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-cancel-npm-"));
      dirs.push(work);
      // A package without dependencies needs no registry: offline, with a cache of its own.
      for (const [key, value] of [
        ["npm_config_offline", "true"],
        ["npm_config_cache", path.join(work, "npm-cache")],
        ["npm_config_update_notifier", "false"],
      ] as const) {
        savedEnv.set(key, process.env[key]);
        process.env[key] = value;
      }
      const t = await createTestApp();
      apps.push(t);
      const { cookie } = await loginAdmin(t.app);
      const admin = apiClient(t.app, cookie);
      const prefix = path.join(t.root, "plugins");
      const archive = (files: Files, run?: string) =>
        admin.post("/api/projects/default_project/plugins/installed/archive", {
          dataBase64: zip(files),
          overwrite: true,
          ...(run !== undefined ? { run } : {}),
        });

      expect((await archive(notes("1.0.0"))).status).toBe(201);
      const before = await treeOf(prefix);

      // 2.0.0's install script writes its pid where the test reads it, then holds the install.
      const pidFile = path.join(work, "script.pid");
      const upgrade = archive(
        {
          ...notes("2.0.0", { scripts: { install: "node hold.cjs" } }),
          "hold.cjs": `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`,
        },
        "run-npm-script-01",
      );
      await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), {
        timeout: 120_000,
        interval: 100,
      });
      const scriptPid = Number(readFileSync(pidFile, "utf8"));
      expect(alive(scriptPid)).toBe(true);

      const cancel = await admin.delete(
        "/api/projects/default_project/plugins/installed/runs/run-npm-script-01",
      );
      expect(cancel.status).toBe(202);
      const answer = await upgrade;
      expect(answer.status).toBe(409);
      expect(await answer.json()).toMatchObject({ error: { code: "install_cancelled" } });
      await vi.waitFor(() => expect(alive(scriptPid)).toBe(false), { timeout: 10_000 });

      expect(await treeOf(prefix)).toEqual(before);
      expect((await library(admin)).find((p) => p.package === "@acme/notes")?.version).toBe(
        "1.0.0",
      );

      const again = await archive(notes("2.0.0"), "run-npm-script-02");
      expect(again.status).toBe(201);
      expect(((await again.json()) as InstalledPluginsResponse).installed).toMatchObject({
        name: "@acme/notes",
        version: "2.0.0",
      });
      expect(existsSync(path.join(prefix, ".install"))).toBe(false);
    },
  );
});

describe("the cancel route", () => {
  it("answers 404 for no install under way, refuses a member, and refuses a malformed run id", async () => {
    const t = await createTestApp();
    apps.push(t);
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const member = apiClient(t.app, (await provisionUser(t.app, "member1")).cookie);
    const missing = await admin.delete(
      "/api/projects/default_project/plugins/installed/runs/run-nothing-01",
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "install_not_found" } });
    expect(
      (await member.delete("/api/projects/default_project/plugins/installed/runs/run-nothing-01"))
        .status,
    ).toBe(403);
    const badId = await admin.post("/api/projects/default_project/plugins/installed", {
      specifier: "@acme/notes",
      run: "no spaces allowed",
    });
    expect(badId.status).toBe(400);
  });
});
