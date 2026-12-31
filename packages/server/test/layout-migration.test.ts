/**
 * The server and the data root's `projects/` level (PRFC-0034), on data roots built in the old
 * layout by the test — never a real root:
 *
 * - A start migrates the root before it serves: its Projects are listed from `projects/`, the
 *   stored Session Workspaces under a moved folder are rewritten, and the Project opens.
 * - A Project called `projects` keeps the server from starting, naming the Project and the fix.
 * - A Project whose `system_agent` is an Agent of the user's keeps its Benchmarks in the old
 *   folder.
 * - A Project this server makes — the seeded `default_project` of a fresh root, one created
 *   later — gets the link at its old place the migration leaves, so a build from before
 *   `projects/` writing there reaches its folder rather than making a second one the next start
 *   stops on (issue #2192); a name already taken at the top level is left alone, an id without
 *   an underscore (which a server folder may take later) gets none, and deleting the Project
 *   removes its link.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  legacyBenchmarksDir,
  listProjectDirs,
  migrateDataRootLayout,
  projectDir,
  resolveBenchmarksDir,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SESSION_SCHEMA } from "@prismshadow/penguin-library-session";
import { apiClient, createTestApp, loginAdmin, type TestApp } from "./helpers.js";

let t: TestApp | undefined;

afterEach(async () => {
  await t?.cleanup();
  t = undefined;
});

async function write(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text, "utf8");
}

describe("a server start on a data root in the old layout", () => {
  it("moves its Projects under projects/ before serving, with the Workspaces web.db stores", async () => {
    const SESSION = "session-2026-11-01-10-00-00-abcdef01";
    let oldWorkspace = "";
    t = await createTestApp({
      durableDatabase: true,
      beforeSeed: async (root) => {
        await write(path.join(root, "default_project", ".project_config.toml"), "");
        oldWorkspace = path.join(
          root,
          "default_project",
          "agents",
          "default_agent",
          "workspaces",
          "tmp-0a1b2c3d",
        );
        await fs.mkdir(oldWorkspace, { recursive: true });
        const db = openDatabase(path.join(root, "web.db"), [SESSION_SCHEMA]);
        db.prepare(
          "INSERT INTO sessions (session_id, project_id, agent_id, provider, model_id, workspace, created_at) VALUES (?, 'default_project', 'default_agent', 'deepseek', 'deepseek-flash', ?, ?)",
        ).run(SESSION, oldWorkspace, "2026-11-01T10:00:00.000Z");
        db.close();
      },
    });

    expect((await listProjectDirs(t.root)).map((p) => p.id)).toEqual(["default_project"]);
    expect((await fs.lstat(path.join(t.root, "default_project"))).isSymbolicLink()).toBe(true);
    const row = t.deps.db
      .prepare("SELECT workspace FROM sessions WHERE session_id = ?")
      .get(SESSION) as { workspace: string };
    expect(row.workspace).toBe(
      path.join(
        projectDir(t.root, "default_project"),
        "agents",
        "default_agent",
        "workspaces",
        "tmp-0a1b2c3d",
      ),
    );
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const agents = (await (await admin.get("/api/projects/default_project/agents")).json()) as {
      agents: { agentId: string }[];
    };
    expect(agents.agents.map((a) => a.agentId)).toContain("default_agent");
  });

  it("does not start while a Project is called projects, and says what to do", async () => {
    await expect(
      createTestApp({
        beforeSeed: async (root) => {
          await write(path.join(root, "projects", ".project_config.toml"), "");
          await write(path.join(root, "acme", ".project_config.toml"), "");
        },
      }),
    ).rejects.toThrow(
      /a Project named "projects".*Nothing was moved\. Start the previous version, move this Project's Agents/s,
    );
  });
});

describe("Benchmarks in the old Evaluation Center's data folder", () => {
  it("stay in the old folder of a Project whose system_agent is an Agent of the user's", async () => {
    t = await createTestApp();
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    expect((await admin.post("/api/projects", { projectId: "mine", name: "Mine" })).status).toBe(
      201,
    );
    // The Agent holding the id carries no `system: true`: it is the user's own (compat C1).
    expect((await admin.get("/api/projects/mine/agents")).status).toBe(200);
    const config = systemConfigPath(t.root, "mine", "system_agent");
    const own = parseYaml(await fs.readFile(config, "utf8")) as Record<string, unknown>;
    delete own.system;
    await fs.writeFile(config, stringifyYaml(own), "utf8");
    const legacy = legacyBenchmarksDir(t.root, "mine");
    await write(
      path.join(legacy, "kept", "benchmark_config.toml"),
      'id = "kept"\ntitle = "Kept"\nstatus = "published"\n',
    );

    const folder = await resolveBenchmarksDir(t.root, "mine");

    expect(folder).toBe(legacy);
    expect(await fs.readdir(folder)).toEqual(["kept"]);
  });
});

describe("a Project this server makes, and a build from before projects/ on the same root", () => {
  it("links a fresh root's default_project at its old place, so an older build's write reaches it", async () => {
    t = await createTestApp();
    const oldPlace = path.join(t.root, "default_project");
    const config = path.join(projectDir(t.root, "default_project"), ".project_config.toml");

    // What a 0.2.18 build does on a rename: it writes the config at the old place.
    const renamed = `${await fs.readFile(config, "utf8")}\n# renamed by an older build\n`;
    await write(path.join(oldPlace, ".project_config.toml"), renamed);

    // The next start's migration finds one folder for the Project, not two.
    await expect(migrateDataRootLayout(t.root)).resolves.toEqual({ movedProjects: [] });
    expect((await fs.lstat(oldPlace)).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(config, "utf8")).toBe(renamed);
    expect((await listProjectDirs(t.root)).map((p) => p.id)).toEqual(["default_project"]);
  });

  it("links a created Project at its old place, and removes the link with the Project", async () => {
    t = await createTestApp();
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    expect(
      (await admin.post("/api/projects", { projectId: "acme_corp", name: "Acme" })).status,
    ).toBe(201);
    const oldPlace = path.join(t.root, "acme_corp");
    expect((await fs.lstat(oldPlace)).isSymbolicLink()).toBe(true);
    expect(await fs.realpath(oldPlace)).toBe(await fs.realpath(projectDir(t.root, "acme_corp")));

    expect((await admin.delete("/api/projects/acme_corp")).status).toBe(204);

    await expect(fs.lstat(oldPlace)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("leaves a name already taken at the top level as it is", async () => {
    t = await createTestApp({
      beforeSeed: async (root) => write(path.join(root, "my_notes", "readme.txt"), "mine"),
    });
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    expect(
      (await admin.post("/api/projects", { projectId: "my_notes", name: "Notes" })).status,
    ).toBe(201);

    const oldPlace = path.join(t.root, "my_notes");
    expect((await fs.lstat(oldPlace)).isDirectory()).toBe(true);
    expect(await fs.readFile(path.join(oldPlace, "readme.txt"), "utf8")).toBe("mine");
    expect((await listProjectDirs(t.root)).map((p) => p.id)).toContain("my_notes");
  });

  it("links no Project whose id could be a folder the server makes later", async () => {
    t = await createTestApp();
    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    expect(
      (await admin.post("/api/projects", { projectId: "reports", name: "Reports" })).status,
    ).toBe(201);

    await expect(fs.lstat(path.join(t.root, "reports"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
