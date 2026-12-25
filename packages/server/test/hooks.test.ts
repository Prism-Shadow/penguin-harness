/**
 * Hook packages: the routes that list, install, export and remove them, and what an installed
 * package does to a conversation. Whether Sessions run hooks at all is the Agent-level
 * `hooks.enabled` switch, tested with the rest of the Agent config (prompt-sections.test.ts).
 *
 * - The list shows what a library install wrote (with no switch written into the manifest) and
 *   a package written by hand whose manifest names only the hook point it uses.
 * - A zip installs under its top directory's name, or the manifest's for a root layout, and
 *   uninstalls; a manifest the loader or a Session could not run is refused, writing nothing; a
 *   user_prompt command's trigger is kept.
 * - Zip-slip paths, malformed bodies, an entry over the per-file cap (however small the
 *   archive) and an entry lying about its size are refused, writing nothing.
 * - Installing over an installed package is a 409 hook_exists; overwrite replaces the whole
 *   directory.
 * - An export round-trips byte-identically and re-imports on another Agent; a package not
 *   installed is a 404.
 * - A package with nested `hooks.ToolResultTransform` (including a matcher) lists its event,
 *   round-trips through export and re-import, and a malformed nested handler is rejected with 400.
 * - In a real conversation, an every-prompt package's context follows the user's message,
 *   stamped harness, live and in the history; a package installed or removed through the
 *   routes reaches the open conversation on its next Task.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hooksDir } from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type {
  AgentHooksResponse,
  MessagesResponse,
  ProjectCreateResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import { apiClient, createTestApp, provisionUser, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import {
  MOCK_MODEL_ID,
  clockContext,
  clockPackageFiles,
  requestText,
  startMockLLM,
  userTexts,
  writeClockPackage,
} from "./live-session.js";
import type { MockLLM } from "./live-session.js";

describe("hooks api", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let member: ReturnType<typeof apiClient>;
  let outsider: ReturnType<typeof apiClient>;
  let projectId: string;
  const base = (agentId: string) => `/api/projects/${projectId}/agents/${agentId}/hooks`;
  const plugins = (agentId: string) => `/api/projects/${projectId}/agents/${agentId}/plugins`;
  const manifestFile = (agentId: string, name: string) =>
    path.join(hooksDir(t.root, projectId, agentId), name, "hooks.json");

  // Every case works on an Agent of its own, so one app serves them all.
  beforeAll(async () => {
    t = await createTestApp();
    const a = await provisionUser(t.app, "owner_h");
    const b = await provisionUser(t.app, "member_h");
    const c = await provisionUser(t.app, "outsider_h");
    owner = apiClient(t.app, a.cookie);
    member = apiClient(t.app, b.cookie);
    outsider = apiClient(t.app, c.cookie);
    const created = (await (
      await owner.post("/api/projects", { projectId: "owner_h-hooks", name: "hooks project" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "member_h" })).status,
    ).toBe(201);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  /** Creates a plain Agent with no plugins installed, not even the ones every new Agent gets. */
  async function createPlainAgent(agentId: string): Promise<void> {
    const res = await owner.post(`/api/projects/${projectId}/agents`, {
      agentId,
      defaultPlugins: false,
    });
    expect(res.status).toBe(201);
  }

  /** A canonical manifest, in the field order the installer writes, so an upload of it re-exports byte-identically. */
  const MANIFEST = {
    name: "zip-hook",
    description: "Zip demo hook",
    description_zh: "示例钩子",
    version: "2026.09.02.1",
    stop: [{ command: "stop.mjs", timeout: 5 }],
    pre_tool_use: [],
    user_prompt: [],
  };
  const STOP_MJS = "process.stdout.write('{}');\n";
  const manifestText = (manifest: unknown): string => `${JSON.stringify(manifest, null, 2)}\n`;
  /** Builds an in-memory zip and returns it base64-encoded (the request wire format). */
  const zipB64 = (files: Record<string, Uint8Array>): string =>
    Buffer.from(zipSync(files)).toString("base64");
  /** A package under one top-level directory: the manifest plus its one script. */
  const packageFiles = (
    dir = "zip-hook",
    manifest: unknown = MANIFEST,
  ): Record<string, Uint8Array> => ({
    [`${dir}/hooks.json`]: strToU8(manifestText(manifest)),
    [`${dir}/stop.mjs`]: strToU8(STOP_MJS),
  });
  /**
   * Rewrites one entry's declared uncompressed size in both the local and the central header
   * (fflate reads the central one) and reports that record's compression method. No zip writer
   * produces this; a hand-rolled archive does, and the declared size is what unzipSync
   * allocates — but only on the deflate path: a stored entry (method 0) is sliced at its
   * compressed size and never reads the declared one, so a fixture that stored its payload
   * would reproduce nothing. The caller asserts the method for that reason.
   */
  const declareSize = (
    zip: Uint8Array,
    entry: string,
    declared: number,
  ): { zip: Uint8Array; method: number } => {
    const want = strToU8(entry);
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const nameAt = (off: number): boolean => want.every((b, k) => zip[off + k] === b);
    let method = -1;
    for (let i = 0; i + 46 <= zip.length; i++) {
      const sig = dv.getUint32(i, true);
      // Local file header: method at +8, uncompressed size at +22, name length at +26, name at +30.
      if (sig === 0x04034b50 && dv.getUint16(i + 26, true) === want.length && nameAt(i + 30)) {
        dv.setUint32(i + 22, declared, true);
      }
      // Central directory header: method at +10, uncompressed size at +24, name length at +28, name at +46.
      if (sig === 0x02014b50 && dv.getUint16(i + 28, true) === want.length && nameAt(i + 46)) {
        method = dv.getUint16(i + 10, true);
        dv.setUint32(i + 24, declared, true);
      }
    }
    return { zip, method };
  };

  it("lists what a library install wrote, and the installer writes no switch into the manifest", async () => {
    await createPlainAgent("sw_agent");
    expect((await member.post(plugins("sw_agent"), { names: ["goal"] })).status).toBe(201);
    const list = (await (await member.get(base("sw_agent"))).json()) as AgentHooksResponse;
    expect(list.hooks.map((h) => [h.name, h.events])).toEqual([["goal", ["user_prompt", "stop"]]]);
    const manifest = JSON.parse(await fs.readFile(manifestFile("sw_agent", "goal"), "utf8"));
    expect("enabled" in manifest).toBe(false);
  });

  it("lists a package written by hand whose manifest names only the hook point it uses", async () => {
    await createPlainAgent("hand_agent");
    await writeClockPackage(hooksDir(t.root, projectId, "hand_agent"));
    const res = await member.get(base("hand_agent"));
    expect(res.status).toBe(200);
    expect(((await res.json()) as AgentHooksResponse).hooks).toEqual([
      { name: "clock", description: "", version: "", events: ["user_prompt"] },
    ]);
  });

  it("archive: the single-top-dir layout installs under the directory name, the root layout under the manifest's; uninstall works on it", async () => {
    await createPlainAgent("zip_agent");
    const url = `${base("zip_agent")}/archive`;
    // The manifest says zip-hook, but the top-level directory is dir-hook: the directory
    // name is the identity (the rule listInstalledHooks applies), and the written manifest
    // says so too. The explicit directory entry ("dir-hook/") is ignored, not read as a file.
    const res = await member.post(url, {
      dataBase64: zipB64({
        "dir-hook/": new Uint8Array(0),
        ...packageFiles("dir-hook"),
        "dir-hook/lib/util.mjs": strToU8("export const x = 1;\n"),
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentHooksResponse;
    expect(body.hooks.map((h) => [h.name, h.version, h.events])).toEqual([
      ["dir-hook", "2026.09.02.1", ["stop"]],
    ]);
    expect(body.hooks[0]!.descriptionZh).toBe("示例钩子");
    const dir = path.join(hooksDir(t.root, projectId, "zip_agent"), "dir-hook");
    expect(JSON.parse(await fs.readFile(path.join(dir, "hooks.json"), "utf8"))).toMatchObject({
      name: "dir-hook",
      stop: [{ command: "stop.mjs", timeout: 5 }],
    });
    expect(await fs.readFile(path.join(dir, "stop.mjs"), "utf8")).toBe(STOP_MJS);
    expect(await fs.readFile(path.join(dir, "lib", "util.mjs"), "utf8")).toBe(
      "export const x = 1;\n",
    );

    // Root layout: the name comes from the manifest; the point lists it omits are written
    // as empty arrays, so the loader and the Session always find arrays.
    const root = await member.post(url, {
      dataBase64: zipB64({
        "hooks.json": strToU8(
          manifestText({
            name: "root-hook",
            version: "2026.09.02.2",
            user_prompt: [{ command: "expand.mjs" }],
          }),
        ),
        "expand.mjs": strToU8(STOP_MJS),
      }),
    });
    expect(root.status).toBe(201);
    const both = (await root.json()) as AgentHooksResponse;
    expect(both.hooks.map((h) => h.name)).toEqual(["dir-hook", "root-hook"]);
    expect(both.hooks[1]).toMatchObject({ description: "", events: ["user_prompt"] });
    expect(JSON.parse(await fs.readFile(manifestFile("zip_agent", "root-hook"), "utf8"))).toEqual({
      name: "root-hook",
      version: "2026.09.02.2",
      user_prompt: [{ command: "expand.mjs" }],
      description: "",
      stop: [],
      pre_tool_use: [],
    });

    // Uninstall goes through the same DELETE as library packages: 204, directory gone.
    expect((await member.delete(`${base("zip_agent")}/root-hook`)).status).toBe(204);
    await expect(
      fs.access(path.join(hooksDir(t.root, projectId, "zip_agent"), "root-hook")),
    ).rejects.toThrow();
    // Outsiders never reach the archive routes.
    expect((await outsider.post(url, { dataBase64: "AAAA" })).status).toBe(404);
    expect((await outsider.get(`${base("zip_agent")}/dir-hook/archive`)).status).toBe(404);
  });

  it("archive: manifest validation rejects what the loader and the Session could not run, writing nothing", async () => {
    await createPlainAgent("zip_manifest_agent");
    const url = `${base("zip_manifest_agent")}/archive`;
    const cases: Array<[string, Record<string, Uint8Array>]> = [
      ["not JSON", { "h/hooks.json": strToU8("{"), "h/stop.mjs": strToU8(STOP_MJS) }],
      ["an array", { "h/hooks.json": strToU8("[]"), "h/stop.mjs": strToU8(STOP_MJS) }],
      [
        "an invalid name (root layout)",
        {
          "hooks.json": strToU8(manifestText({ ...MANIFEST, name: "bad name!" })),
          "stop.mjs": strToU8(STOP_MJS),
        },
      ],
      [
        "an invalid directory name",
        {
          "bad name!/hooks.json": strToU8(manifestText(MANIFEST)),
          "bad name!/stop.mjs": strToU8(STOP_MJS),
        },
      ],
      [
        "a command missing from the archive",
        packageFiles("h", { ...MANIFEST, stop: [{ command: "missing.mjs" }] }),
      ],
      [
        "a command pointing outside the package",
        { ...packageFiles("h", { ...MANIFEST, stop: [{ command: "../stop.mjs" }] }) },
      ],
      ["an absolute command", packageFiles("h", { ...MANIFEST, stop: [{ command: "/stop.mjs" }] })],
      ["a non-object command", packageFiles("h", { ...MANIFEST, stop: ["stop.mjs"] })],
      ["a non-array point list", packageFiles("h", { ...MANIFEST, stop: { command: "stop.mjs" } })],
      [
        "a non-positive timeout",
        packageFiles("h", { ...MANIFEST, stop: [{ command: "stop.mjs", timeout: 0 }] }),
      ],
      ["no commands at all", packageFiles("h", { ...MANIFEST, stop: [] })],
      ["a non-string description", packageFiles("h", { ...MANIFEST, description: 1 })],
      [
        "an unknown trigger",
        packageFiles("h", {
          ...MANIFEST,
          user_prompt: [{ command: "stop.mjs", trigger: "later" }],
        }),
      ],
      [
        "a non-string trigger",
        packageFiles("h", { ...MANIFEST, user_prompt: [{ command: "stop.mjs", trigger: true }] }),
      ],
    ];
    for (const [label, files] of cases) {
      const res = await member.post(url, { dataBase64: zipB64(files) });
      expect(res.status, label).toBe(400);
    }
    const list = (await (
      await member.get(base("zip_manifest_agent"))
    ).json()) as AgentHooksResponse;
    expect(list.hooks).toEqual([]);
  });

  it("archive: a user_prompt command's trigger, host or prompt, is kept in the written manifest", async () => {
    await createPlainAgent("zip_trigger_agent");
    const userPrompt = [
      { command: "start.mjs", timeout: 60, trigger: "host" },
      { command: "note.mjs", trigger: "prompt" },
    ];
    const res = await member.post(`${base("zip_trigger_agent")}/archive`, {
      dataBase64: zipB64({
        "flow/hooks.json": strToU8(
          manifestText({ ...MANIFEST, name: "flow", stop: [], user_prompt: userPrompt }),
        ),
        "flow/start.mjs": strToU8(STOP_MJS),
        "flow/note.mjs": strToU8(STOP_MJS),
      }),
    });
    expect(res.status).toBe(201);
    expect(((await res.json()) as AgentHooksResponse).hooks).toMatchObject([
      { name: "flow", events: ["user_prompt"] },
    ]);
    const written = JSON.parse(
      await fs.readFile(manifestFile("zip_trigger_agent", "flow"), "utf8"),
    );
    expect(written.user_prompt).toEqual(userPrompt);
  });

  it("archive: zip-slip entry paths and malformed bodies are rejected with 400, nothing written", async () => {
    await createPlainAgent("zip_shape_agent");
    const url = `${base("zip_shape_agent")}/archive`;
    for (const entry of ["../evil.mjs", "/abs/hooks.json", "C:/x/hooks.json", "h\\hooks.json"]) {
      const res = await member.post(url, {
        dataBase64: zipB64({ ...packageFiles("h"), [entry]: strToU8("x") }),
      });
      expect(res.status, entry).toBe(400);
    }
    // Not base64 / not a zip / empty / no manifest / two top-level directories.
    expect((await member.post(url, { dataBase64: "" })).status).toBe(400);
    expect((await member.post(url, { dataBase64: "AAAA" })).status).toBe(400);
    expect((await member.post(url, { dataBase64: zipB64({}) })).status).toBe(400);
    expect(
      (await member.post(url, { dataBase64: zipB64({ "h/stop.mjs": strToU8(STOP_MJS) }) })).status,
    ).toBe(400);
    expect(
      (
        await member.post(url, {
          dataBase64: zipB64({ ...packageFiles("a"), ...packageFiles("b") }),
        })
      ).status,
    ).toBe(400);
    // A file entry named exactly like the single top level: its relative path would be empty,
    // and writing it would land on the staging directory itself.
    expect(
      (await member.post(url, { dataBase64: zipB64({ ...packageFiles("h"), h: strToU8("x") }) }))
        .status,
    ).toBe(400);
    await expect(fs.readdir(hooksDir(t.root, projectId, "zip_shape_agent"))).resolves.toEqual([]);
  });

  it("archive: an entry over the per-file cap is refused however small the archive is", async () => {
    await createPlainAgent("zip_bomb_agent");
    const url = `${base("zip_bomb_agent")}/archive`;
    // 8MB of zeros deflate to a few KB, so the request caps never see it coming: the only
    // thing between this upload and 8MB of heap is where the per-file cap is applied.
    const zip = zipSync({ ...packageFiles("h"), "h/pad.bin": new Uint8Array(8 * 1024 * 1024) });
    expect(zip.byteLength).toBeLessThan(64 * 1024);
    const res = await member.post(url, { dataBase64: Buffer.from(zip).toString("base64") });
    expect(res.status).toBe(400);
    // Naming the entry pins the refusal to the per-file declared-size branch, rather than to
    // some total measured later; the sub-64KB archive is the proof nothing post-inflation
    // could have done it without first putting the 8MB on the heap.
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain(
      "5MB uncompressed limit: h/pad.bin",
    );
    await expect(fs.readdir(hooksDir(t.root, projectId, "zip_bomb_agent"))).resolves.toEqual([]);
  });

  it("archive: an entry that lies about its uncompressed size is refused, not installed", async () => {
    await createPlainAgent("zip_lie_agent");
    const url = `${base("zip_lie_agent")}/archive`;
    // The other half of the bomb, and the one a cap on the inflated bytes cannot see at all:
    // unzipSync allocates the DECLARED size and inflates into it, then hands back a view of
    // the real length. So a sub-kilobyte archive whose 5-byte entry declares 512MB takes
    // 512MB of heap and returns 5 bytes — a check on the returned bytes reads 5 and installs
    // the package (pre-fix this route answered 201 here).
    const { zip, method } = declareSize(
      zipSync({ ...packageFiles("h"), "h/pad.bin": strToU8("hello") }),
      "h/pad.bin",
      512 * 1024 * 1024,
    );
    // Deflate, not stored: a stored entry is sliced at its compressed size and never reads
    // the declared one, which would make this fixture prove nothing.
    expect(method).toBe(8);
    expect(zip.byteLength).toBeLessThan(1024);
    const res = await member.post(url, { dataBase64: Buffer.from(zip).toString("base64") });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain(
      "5MB uncompressed limit: h/pad.bin",
    );
    await expect(fs.readdir(hooksDir(t.root, projectId, "zip_lie_agent"))).resolves.toEqual([]);
  });

  it("archive: already installed is 409 hook_exists; overwrite replaces the directory (stale files removed)", async () => {
    await createPlainAgent("zip_over_agent");
    const url = `${base("zip_over_agent")}/archive`;
    const first = await member.post(url, {
      dataBase64: zipB64({ ...packageFiles(), "zip-hook/old.txt": strToU8("old\n") }),
    });
    expect(first.status).toBe(201);

    // Same name again without overwrite: 409 with the name at the end of the message (the
    // web tab reads it from there for the overwrite confirmation copy).
    const again = await member.post(url, { dataBase64: zipB64(packageFiles()) });
    expect(again.status).toBe(409);
    const err = (await again.json()) as { error: { code: string; message: string } };
    expect(err.error.code).toBe("hook_exists");
    expect(err.error.message).toMatch(/: zip-hook$/);

    // overwrite: true replaces the whole directory: old.txt is gone, new.txt appears.
    const res = await member.post(url, {
      dataBase64: zipB64({
        ...packageFiles("zip-hook", { ...MANIFEST, version: "2026.09.02.3" }),
        "zip-hook/new.txt": strToU8("new\n"),
      }),
      overwrite: true,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentHooksResponse;
    expect(body.hooks.find((h) => h.name === "zip-hook")!.version).toBe("2026.09.02.3");
    const dir = path.join(hooksDir(t.root, projectId, "zip_over_agent"), "zip-hook");
    expect(await fs.readFile(path.join(dir, "new.txt"), "utf8")).toBe("new\n");
    await expect(fs.access(path.join(dir, "old.txt"))).rejects.toThrow();
  });

  it("archive export: a single-top-dir zip round-trips byte-identically; a non-installed name is 404", async () => {
    await createPlainAgent("zip_export_agent");
    const url = base("zip_export_agent");
    const files: Record<string, Uint8Array> = {
      ...packageFiles(),
      "zip-hook/icon.svg": strToU8('<svg viewBox="0 0 24 24"><path d="M2 2h20"/></svg>\n'),
      "zip-hook/lib/util.mjs": strToU8("export const x = 1;\n"),
    };
    expect((await member.post(`${url}/archive`, { dataBase64: zipB64(files) })).status).toBe(201);

    // A direct binary attachment (application/zip); the manifest's version names the file.
    const res = await member.get(`${url}/zip-hook/archive`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''zip-hook-v2026.09.02.1.zip",
    );
    const entries = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const fileNames = Object.keys(entries).filter((n) => !n.endsWith("/"));
    expect(fileNames.sort()).toEqual(Object.keys(files).sort());
    for (const [name, data] of Object.entries(files)) {
      expect(Buffer.from(entries[name]!), name).toEqual(Buffer.from(data));
    }

    // The export re-imports on another Agent unchanged.
    await createPlainAgent("zip_import_agent");
    const moved = await member.post(`${base("zip_import_agent")}/archive`, {
      dataBase64: Buffer.from(
        await (await member.get(`${url}/zip-hook/archive`)).arrayBuffer(),
      ).toString("base64"),
    });
    expect(moved.status).toBe(201);
    expect(((await moved.json()) as AgentHooksResponse).hooks).toMatchObject([
      { name: "zip-hook" },
    ]);

    // Not installed → 404 (the same criterion as uninstall); no real version → bare filename.
    expect((await member.get(`${url}/no-such-hook/archive`)).status).toBe(404);
    expect(
      (
        await member.post(`${url}/archive`, {
          dataBase64: zipB64(packageFiles("nover-hook", { ...MANIFEST, version: "v1" })),
        })
      ).status,
    ).toBe(201);
    const plain = await member.get(`${url}/nover-hook/archive`);
    expect(plain.status).toBe(200);
    expect(plain.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''nover-hook.zip",
    );
  });

  it("archive: nested hooks.ToolResultTransform lists its event, round-trips, and rejects malformed handlers", async () => {
    await createPlainAgent("zip_session_agent");
    const url = base("zip_session_agent");
    const nested = {
      ToolResultTransform: [
        { matcher: "Bash", hooks: [{ type: "command", command: "node stop.mjs", timeout: 5 }] },
      ],
    };
    const manifest = { ...MANIFEST, name: "session-hook", stop: [], hooks: nested };

    const uploaded = await member.post(`${url}/archive`, {
      dataBase64: zipB64(packageFiles("session-hook", manifest)),
    });
    expect(uploaded.status).toBe(201);
    expect(((await uploaded.json()) as AgentHooksResponse).hooks).toMatchObject([
      { name: "session-hook", events: ["ToolResultTransform"] },
    ]);

    const listed = (await (await member.get(url)).json()) as AgentHooksResponse;
    expect(listed.hooks).toMatchObject([{ name: "session-hook", events: ["ToolResultTransform"] }]);

    const exported = await member.get(`${url}/session-hook/archive`);
    expect(exported.status).toBe(200);
    const zipBytes = new Uint8Array(await exported.arrayBuffer());
    const exportedManifest = JSON.parse(
      Buffer.from(unzipSync(zipBytes)["session-hook/hooks.json"]!).toString("utf8"),
    );
    expect(exportedManifest.hooks).toEqual(nested);

    expect((await member.delete(`${url}/session-hook`)).status).toBe(204);
    const reimported = await member.post(`${url}/archive`, {
      dataBase64: Buffer.from(zipBytes).toString("base64"),
    });
    expect(reimported.status).toBe(201);
    expect(((await reimported.json()) as AgentHooksResponse).hooks).toMatchObject([
      { name: "session-hook", events: ["ToolResultTransform"] },
    ]);
    const written = JSON.parse(
      await fs.readFile(manifestFile("zip_session_agent", "session-hook"), "utf8"),
    );
    expect(written.hooks).toEqual(nested);

    const bad = await member.post(`${url}/archive`, {
      dataBase64: zipB64(
        packageFiles("bad-hook", {
          ...MANIFEST,
          name: "bad-hook",
          hooks: { ToolResultTransform: [{ hooks: [{ type: "command" }] }] },
        }),
      ),
    });
    expect(bad.status).toBe(400);
    const afterBad = (await (await member.get(url)).json()) as AgentHooksResponse;
    expect(afterBad.hooks.map((h) => h.name)).toEqual(["session-hook"]);
  });
});

describe("hook packages in a conversation", { timeout: 30_000 }, () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;
  let projectId: string;
  let mock: MockLLM;
  const hooks = () => `/api/projects/${projectId}/agents/default_agent/hooks`;

  beforeEach(async () => {
    mock = await startMockLLM();
    // The app's own loader builds a real core Session per conversation. Titles stay off, so
    // the model is asked for the Tasks alone.
    t = await createTestApp({ titles: { maybeGenerate: () => {} } });
    const { cookie } = await provisionUser(t.app, "clock_user");
    api = apiClient(t.app, cookie);
    const created = (await (
      await api.post("/api/projects", { projectId: "clock_user-hooks", name: "clock project" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    const models = await api.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status).toBe(200);
  });
  afterEach(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  /** Opens a conversation with default_agent and collects what its channel publishes. */
  async function openConversation(): Promise<{ sessionId: string; events: ChannelEvent[] }> {
    const res = await api.post(`/api/projects/${projectId}/agents/default_agent/sessions`, {});
    expect(res.status).toBe(201);
    const { session } = (await res.json()) as SessionCreateResponse;
    const events: ChannelEvent[] = [];
    t.deps.channels.get(session.sessionId).subscribe((e) => events.push(e));
    return { sessionId: session.sessionId, events };
  }

  async function runTask(sessionId: string, text: string): Promise<void> {
    const res = await api.post(`/api/sessions/${sessionId}/tasks`, {
      input: [{ type: "text", text }],
    });
    expect(res.status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(sessionId) === "idle", 20_000);
  }

  const streamed = (events: ChannelEvent[]): AmspRecord[] =>
    events.filter((e) => e.event === undefined).map((e) => JSON.parse(e.data) as AmspRecord);

  it("an ordinary task: a hand-written every-prompt package's context follows the user's message, stamped harness, live and in the history", async () => {
    await writeClockPackage(hooksDir(t.root, projectId, "default_agent"));
    const { sessionId, events } = await openConversation();

    await runTask(sessionId, "what time is it");

    const expected = [
      { sender: "user", text: "what time is it" },
      { sender: "harness", text: clockContext("what time is it") },
    ];
    expect(userTexts(streamed(events))).toEqual(expected);
    const history = (await (
      await api.get(`/api/sessions/${sessionId}/messages`)
    ).json()) as MessagesResponse;
    expect(userTexts(history.messages)).toEqual(expected);
    // And the model read it right behind the question.
    expect(mock.requests).toHaveLength(1);
    const sent = requestText(mock.requests[0]!);
    expect(sent.indexOf("what time is it")).toBeGreaterThan(-1);
    expect(sent.indexOf("what time is it")).toBeLessThan(
      sent.indexOf(clockContext("what time is it")),
    );
  });

  it("a package installed or uninstalled through the routes reaches the open conversation on its next task", async () => {
    const { sessionId, events } = await openConversation();
    await runTask(sessionId, "first");

    const install = await api.post(`${hooks()}/archive`, {
      dataBase64: Buffer.from(
        zipSync(
          Object.fromEntries(
            Object.entries(clockPackageFiles()).map(([rel, text]) => [
              `clock/${rel}`,
              strToU8(text),
            ]),
          ),
        ),
      ).toString("base64"),
    });
    expect(install.status).toBe(201);
    await runTask(sessionId, "second");

    expect((await api.delete(`${hooks()}/clock`)).status).toBe(204);
    await runTask(sessionId, "third");

    expect(userTexts(streamed(events))).toEqual([
      { sender: "user", text: "first" },
      { sender: "user", text: "second" },
      { sender: "harness", text: clockContext("second") },
      { sender: "user", text: "third" },
    ]);
  });
});
