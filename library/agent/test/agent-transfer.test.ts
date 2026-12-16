/**
 * What an import does around the swap, for the piece this package owns:
 * a `.vault.toml` inside a package is ignored; the current vault survives. And what a tar.gz
 * package's links can do: a link whose target climbs out of the package never lands, and one
 * whose target is thousands of directories deep is refused without stalling the extraction.
 *
 * An import's other guarantees — the history kept, no `.git` of any spelling extracted, the
 * workbenches released before the swap and waited for while it runs, the one-time workbench
 * migration — exercise the workbench mechanism, which this package must not reach; they stay
 * with the server's tests, which own that mechanism.
 */
import fs from "node:fs/promises";
import path from "node:path";
import * as tar from "tar";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentStateDir, loadAgentVault, saveAgentVault } from "@prismshadow/penguin-core";
import type { AgentArchiveImportResponse } from "../src/types.js";
import { AgentWorld, TestAccess, makeTempRoot, removeTempRoot } from "./helpers.js";

describe("agent import: the vault", () => {
  let world: AgentWorld;
  let owner: ReturnType<AgentWorld["client"]>;
  let projectId: string;
  const base = () => `/api/projects/${projectId}/agents/default_agent`;
  const overwrite = (archive: Uint8Array) =>
    owner.upload(
      `/api/projects/${projectId}/agents/import?agentId=default_agent&overwrite=1`,
      archive,
    );

  beforeAll(async () => {
    world = new AgentWorld(await makeTempRoot(), {
      access: new TestAccess({ owner_a: "owner" }),
    });
    owner = world.client("owner_a");
    projectId = "owner_a-snap";
    await world.createAgent(projectId, "default_agent");
  });
  afterAll(async () => {
    await removeTempRoot(world.root);
  });

  it("a .vault.toml in the package is ignored; the current vault survives import", async () => {
    await saveAgentVault(world.root, projectId, "default_agent", { TOKEN: "current" });

    // Manually craft a v9 package containing a forged agent_state/.vault.toml.
    const src = path.join(world.root, "crafted");
    await fs.mkdir(path.join(src, "agent_state"), { recursive: true });
    await fs.writeFile(
      path.join(src, "agent_state", "system_config.yaml"),
      'system_prompt: "hi"\nversion: 9\n',
      "utf8",
    );
    await fs.writeFile(path.join(src, "agent_state", ".vault.toml"), 'EVIL = "1"\n', "utf8");
    const crafted = path.join(world.root, "crafted.tar.gz");
    await tar.create({ gzip: true, cwd: src, file: crafted }, ["agent_state"]);

    const res = await overwrite(await fs.readFile(crafted));
    expect(res.status).toBe(201);
    expect(((await res.json()) as AgentArchiveImportResponse).version).toBe(9);

    expect(await loadAgentVault(world.root, projectId, "default_agent")).toEqual({
      TOKEN: "current",
    });
  });
});

describe("agent import: links in a tar.gz package", () => {
  let world: AgentWorld;
  let owner: ReturnType<AgentWorld["client"]>;
  let projectId: string;
  const overwrite = (archive: Uint8Array) =>
    owner.upload(
      `/api/projects/${projectId}/agents/import?agentId=default_agent&overwrite=1`,
      archive,
    );
  /** A v9 package of a valid config and one symbolic link at agent_state/link. */
  const withLink = async (linkpath: string) =>
    new Uint8Array(
      await new Response(
        tar.create({ gzip: true }, [
          new tar.WriteEntry(
            { path: "agent_state/system_config.yaml", mode: 0o644 },
            'system_prompt: "hi"\nversion: 9\n',
          ),
          new tar.WriteEntry({ path: "agent_state/link", type: "SymbolicLink", linkpath }),
        ]),
      ).arrayBuffer(),
    );

  beforeAll(async () => {
    world = new AgentWorld(await makeTempRoot(), {
      access: new TestAccess({ owner_a: "owner" }),
    });
    owner = world.client("owner_a");
    projectId = "owner_a-links";
    await world.createAgent(projectId, "default_agent");
  });
  afterAll(async () => {
    await removeTempRoot(world.root);
  });

  it("never lands a link whose target climbs out of the package", async () => {
    const outside = path.join(world.root, "outside.txt");
    await fs.writeFile(outside, "untouched", "utf8");

    const res = await overwrite(await withLink(`${"../".repeat(8)}outside.txt`));
    expect(res.status).toBe(201);

    const state = agentStateDir(world.root, projectId, "default_agent");
    await expect(fs.lstat(path.join(state, "link"))).rejects.toThrow();
    expect(await fs.readFile(outside, "utf8")).toBe("untouched");
  });

  it("refuses a link whose target is thousands of directories deep, without stalling", async () => {
    const res = await overwrite(await withLink(`${"d/".repeat(12_000)}x`));
    expect(res.status).toBe(201);

    const state = agentStateDir(world.root, projectId, "default_agent");
    await expect(fs.lstat(path.join(state, "link"))).rejects.toThrow();
  });
});
