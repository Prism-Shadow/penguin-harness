/**
 * AppData (PRFC-0036): a system app's own folders in a Project, as the service hands them out —
 * the component this package owns, wired standalone over a real temp root with a Projects port
 * that knows exactly the Projects the test made.
 *
 * - Given a Project, an app's folders are the system Agent's agent-level ones for that app id —
 *   data and cache under `agents/system_agent/app/`, state under `run/` — each a real directory
 *   by the time it is handed out; asking again answers the same.
 * - The `benchmark` app's data is the old Evaluation Center's folder of the Project's Benchmarks:
 *   a Benchmark already there is in the folder it answers.
 * - Given a Project made before the system Agent existed, asking gives it its system Agent first,
 *   and the folders sit under it.
 * - Given a Project whose `system_agent` is the user's own Agent, another app is refused 409
 *   `system_agent_held` and nothing is written into that Agent; the `benchmark` app still answers
 *   the Benchmarks folder, its cache outside that Agent.
 * - A link where one of the folders belongs is refused, and nothing is written through it.
 * - An id that is not one plain segment is 400; a Project the server does not have is 404.
 *
 * The plugin-facing half (a plugin module requiring the host's interface, and one declaring its
 * own view of it) boots the real platform with a plugin host; those cases stay with the server
 * suite (packages/server/test/app-data.test.ts).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  agentDir,
  benchmarksDir,
  legacyBenchmarksDir,
  runDir,
  SYSTEM_AGENT_ID,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { SystemAgentAppData } from "../src/app-data.js";
import { makeTempRoot, removeTempRoot } from "./helpers.js";

const PROJECT = "default_project";

/** The Projects port as the service reads it: a listing of exactly the ids given. */
function projectsOf(...ids: string[]) {
  const known = new Set(ids);
  return {
    findById: (id: string) => (known.has(id) ? { projectId: id } : null),
  };
}

const isDir = async (p: string) => (await fs.lstat(p).catch(() => null))?.isDirectory() === true;

describe("AppData", () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) await removeTempRoot(root);
  });

  /** The service over a fresh root that knows only `PROJECT` exists. */
  async function service() {
    const root = await makeTempRoot();
    roots.push(root);
    const appData = wire(SystemAgentAppData, {
      paths: { root },
      projects: projectsOf(PROJECT),
    });
    return { root, appData };
  }

  it("hands out the system Agent's agent-level folders of the app, made before they are returned", async () => {
    const { root, appData } = await service();
    const paths = await appData.dataPaths(PROJECT, "deck");
    const system = agentDir(root, PROJECT, SYSTEM_AGENT_ID);
    expect(paths.dataDir).toBe(path.join(system, "app", "data", "deck"));
    expect(paths.cacheDir).toBe(path.join(system, "app", "cache", "deck"));
    expect(path.relative(runDir(root), paths.stateDir).split(path.sep)).toHaveLength(3);
    for (const dir of Object.values(paths)) expect(await isDir(dir)).toBe(true);
    if (process.platform !== "win32") {
      expect((await fs.stat(paths.dataDir)).mode & 0o777).toBe(0o700);
    }
    expect(await appData.dataPaths(PROJECT, "deck")).toEqual(paths);
  });

  it("answers the old Benchmarks folder for the benchmark app", async () => {
    const { root, appData } = await service();
    await fs.mkdir(path.join(benchmarksDir(root, PROJECT), "report-writing", "CASE-001-x"), {
      recursive: true,
    });
    const { dataDir } = await appData.dataPaths(PROJECT, "benchmark");
    expect(dataDir).toBe(benchmarksDir(root, PROJECT));
    expect(await isDir(path.join(dataDir, "report-writing"))).toBe(true);
  });

  it("gives a Project made before the system Agent its system Agent first", async () => {
    const { root, appData } = await service();
    const project = "olden-default_project";
    await fs.rm(agentDir(root, project, SYSTEM_AGENT_ID), { recursive: true, force: true });
    const over = wire(SystemAgentAppData, {
      paths: { root },
      projects: projectsOf(PROJECT, project),
    });
    const paths = await over.dataPaths(project, "deck");
    expect(await fs.readFile(systemConfigPath(root, project, SYSTEM_AGENT_ID), "utf8")).toMatch(
      /^system: true$/m,
    );
    expect(paths.dataDir).toBe(
      path.join(agentDir(root, project, SYSTEM_AGENT_ID), "app", "data", "deck"),
    );
  });

  it("writes nothing into the user's own system_agent: another app is 409, benchmark keeps its folder", async () => {
    const { root, appData } = await service();
    const project = "keeper-default_project";
    const theirs = agentDir(root, project, SYSTEM_AGENT_ID);
    // The user's Agent that held the id before the system Agent existed: no `system: true`.
    await fs.mkdir(theirs, { recursive: true });
    await fs.mkdir(path.join(theirs, "agent_state"), { recursive: true });
    await fs.writeFile(systemConfigPath(root, project, SYSTEM_AGENT_ID), "name: Mine\n");

    const over = wire(SystemAgentAppData, {
      paths: { root },
      projects: projectsOf(PROJECT, project),
    });
    await expect(over.dataPaths(project, "deck")).rejects.toMatchObject({
      status: 409,
      code: "system_agent_held",
    });
    const bench = await over.dataPaths(project, "benchmark");
    expect(bench.dataDir).toBe(legacyBenchmarksDir(root, project));
    expect(await isDir(bench.dataDir)).toBe(true);
    for (const dir of [bench.cacheDir, bench.stateDir]) {
      expect(path.relative(theirs, dir).startsWith("..")).toBe(true);
      expect(await isDir(dir)).toBe(true);
    }
    expect(await fs.readdir(theirs)).toEqual(["agent_state"]);
  });

  it("refuses a link where a folder belongs, and writes nothing through it", async () => {
    const { root, appData } = await service();
    const project = "linker-default_project";
    const away = path.join(root, "away");
    await fs.mkdir(away, { recursive: true });
    const apps = path.join(agentDir(root, project, SYSTEM_AGENT_ID), "app");
    // The standalone harness creates no agent dirs of its own; the link goes where the
    // server would have made the folder.
    await fs.mkdir(path.dirname(apps), { recursive: true });
    await fs.rm(apps, { recursive: true, force: true });
    await fs.symlink(away, apps, "dir");
    const over = wire(SystemAgentAppData, {
      paths: { root },
      projects: projectsOf(PROJECT, project),
    });
    await expect(over.dataPaths(project, "deck")).rejects.toThrow(/link or a file/);
    expect(await fs.readdir(away)).toEqual([]);
  });

  it("is 400 for an id that is not one segment and 404 for a Project the server does not have", async () => {
    const { root, appData } = await service();
    await expect(appData.dataPaths(PROJECT, "../deck")).rejects.toMatchObject({ status: 400 });
    await expect(appData.dataPaths("../x", "deck")).rejects.toMatchObject({ status: 400 });
    await expect(appData.dataPaths("nowhere", "deck")).rejects.toMatchObject({
      status: 404,
      code: "project_not_found",
    });
    expect(await isDir(path.join(root, "nowhere"))).toBe(false);
  });
});
