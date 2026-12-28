/**
 * The Agent config route's `mcpServers` list.
 *
 * - A PUT round-trips valid stdio and http entries into system_config.yaml, a plugin's
 *   provenance (`plugin`) and `${KEY}` vault references included, as written.
 * - A PUT that says which list it was made from writes only over that one, also when two arrive at
 *   once; else it is a 409 and the file stays. The list as it was read is that one, however a person
 *   wrote the file, and a refused write keeps none after it from its turn.
 * - An invalid entry is refused with a precise 400 from core's transport resolver (the runtime's
 *   own), so a broken server config cannot be saved and silently skipped at the next Session.
 * - POST /config/mcp-test lists a reachable server's prefixed tools, reports an unreachable one
 *   as ok:false with the connect failure, and refuses a malformed entry before connecting.
 * - mcp-test fills an entry's `${KEY}` references from the Agent's vault only when the entry is
 *   saved on the Agent as tested: a key the vault lacks answers ok:false naming it, without
 *   starting the server; once the key is set the server connects with the value.
 * - A new or changed entry that references the vault gets no value, whoever tests it and
 *   whatever address it names: the answer says to save it first, and nothing is contacted.
 * - mcp-test starts a local server under the confinement of the tested Agent, with the probe's
 *   directory as its Workspace; a refusal to confine it is the probe's failure.
 */
import fs from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { saveAgentVault, systemConfigPath } from "@prismshadow/penguin-core";
import type { AgentConfigResponse, McpServerTestResponse } from "../src/types.js";
import { AgentWorld, TestAccess, makeTempRoot, removeTempRoot } from "./helpers.js";

describe("agent config: mcpServers", () => {
  let world: AgentWorld;
  let owner: ReturnType<AgentWorld["client"]>;
  /** A second member, for the case that probes a saved entry as a non-owner. */
  let member: ReturnType<AgentWorld["client"]>;
  let projectId: string;
  let configPath: string;

  beforeAll(async () => {
    world = new AgentWorld(await makeTempRoot(), {
      access: new TestAccess({ owner_mcp: "owner", member_mcp: "member" }),
    });
    owner = world.client("owner_mcp");
    member = world.client("member_mcp");
  });
  afterAll(async () => {
    await removeTempRoot(world.root);
  });

  // Every case works in a Project of its own.
  let projects = 0;
  afterEach(() => {
    world.confineSpawn = () => null;
  });
  beforeEach(async () => {
    projects += 1;
    projectId = `owner_mcp-mcp_${projects}`;
    await world.createAgent(projectId, "default_agent");
    configPath = `/api/projects/${projectId}/agents/default_agent/config`;
  });

  it("PUT round-trips valid stdio and http entries into the YAML", async () => {
    const servers = [
      { name: "fs", config: { command: "npx", args: ["-y", "pkg"], env: { A: "1" } } },
      {
        name: "web",
        config: { transport: "http", url: "https://example.com/mcp", headers: { "x-k": "v" } },
      },
    ];
    const putRes = await owner.put(configPath, { config: { mcpServers: servers } });
    expect(putRes.status).toBe(200);
    const updated = (await putRes.json()) as AgentConfigResponse;
    expect(updated.config.mcpServers).toEqual(servers);
    const yaml = await fs.readFile(
      systemConfigPath(world.root, projectId, "default_agent"),
      "utf8",
    );
    expect(yaml).toContain("mcpServers:");
    expect(yaml).toContain("https://example.com/mcp");
  });

  describe("a change made from an older list", () => {
    const entry = (name: string, path = "mcp") => ({
      name,
      config: { transport: "http", url: `https://${name}.example/${path}` },
    });
    const put = (mcpServers: unknown, was?: unknown) =>
      owner.put(configPath, {
        config: { mcpServers },
        ...(was !== undefined ? { expected: { mcpServers: was } } : {}),
      });
    const saved = async () =>
      ((await (await owner.get(configPath)).json()) as AgentConfigResponse).config.mcpServers;

    it("is refused, and the file stays", async () => {
      await put([entry("a")]);
      const late = await put([entry("b")], []);
      expect(late.status).toBe(409);
      expect(await late.json()).toMatchObject({ error: { code: "mcp_servers_changed" } });
      expect(await saved()).toEqual([entry("a")]);
      // The same list with its keys in another order is the same list.
      const { name, config } = entry("a");
      const was = [{ config: { url: config.url, transport: "http" }, name }];
      expect((await put([entry("a"), entry("b")], was)).status).toBe(200);
      expect((await put([], "none")).status).toBe(400);
    });

    it("loses to the one that arrived with it", async () => {
      await put([]);
      const answers = await Promise.all([put([entry("a")], []), put([entry("b")], [])]);
      const [a, b] = answers.map((res) => res.status);
      expect([a, b].toSorted()).toEqual([200, 409]);
      expect(await saved()).toEqual([entry(a === 200 ? "a" : "b")]);
    });

    it("counts as current whatever a hand-written file holds", async () => {
      const list = `
    - &one
      name: a
      config: { url: "https://a.example", n: 1.0, day: 2026-01-01, inf: .inf, nan: .nan, no: }
    - { name: b, config: { url: "https://b.example", 1: one, big: 12345678901234567890 } }
    - *one
    -
`;
      await fs.writeFile(
        systemConfigPath(world.root, projectId, "default_agent"),
        `name: n\ntools:\n  mcpServers:${list}`,
      );
      const was = await saved();
      expect(was).toHaveLength(4);
      expect((await put([entry("a")], was)).status).toBe(200);
    });

    it("keeps nobody after it waiting", async () => {
      await put([]);
      const answers = await Promise.all([
        put([{ name: "" }]),
        put([entry("x")], [entry("no")]),
        put([entry("y")]),
      ]);
      expect(answers.map((res) => res.status)).toEqual([400, 409, 200]);
      expect(await saved()).toEqual([entry("y")]);
    });
  });

  it("PUT keeps how a server's tools are offered as written, and refuses what isn't valid", async () => {
    const servers = [
      { name: "said-nothing", config: { url: "https://a.example/mcp" } },
      {
        name: "tracker",
        config: {
          url: "https://b.example/mcp",
          exposure: "on-demand",
          description: "Issues; ${KEY} is no reference here",
          enabledTools: ["list", "get"],
          disabledTools: ["get"],
        },
      },
    ];
    const put = await owner.put(configPath, { config: { mcpServers: servers } });
    expect(put.status).toBe(200);
    expect(((await put.json()) as AgentConfigResponse).config.mcpServers).toEqual(servers);

    for (const wrong of [{ exposure: "lazy" }, { enabledTools: "list" }, { description: 3 }]) {
      const res = await owner.put(configPath, {
        config: { mcpServers: [{ name: "x", config: { url: "https://a.example/mcp", ...wrong } }] },
      });
      expect(res.status).toBe(400);
    }
  });

  it("PUT keeps a plugin's provenance and the entry's vault references as written", async () => {
    const servers = [
      {
        name: "cloudflare-api",
        plugin: "cloudflare",
        config: {
          url: "https://mcp.cloudflare.com/mcp",
          headers: { Authorization: "Bearer ${CLOUDFLARE_API_TOKEN}" },
        },
      },
    ];
    const res = await owner.put(configPath, { config: { mcpServers: servers } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as AgentConfigResponse).config.mcpServers).toEqual(servers);
    const refused = await owner.put(configPath, {
      config: { mcpServers: [{ ...servers[0], plugin: 7 }] },
    });
    expect(refused.status).toBe(400);
  });

  describe("POST /config/mcp-test", () => {
    // The core package's stdio fixture, reused across packages (monorepo-only path — tests
    // are not published); its @modelcontextprotocol/server import resolves from core's own
    // node_modules since resolution starts at the fixture's location. fileURLToPath, not
    // URL#pathname: the latter renders Windows paths as /D:/… which spawn cannot use.
    const FIXTURE = fileURLToPath(
      new URL("../../../packages/core/test/fixtures/mcp-stdio-server.mjs", import.meta.url),
    );

    it("connects to a reachable server and lists its prefixed tools", async () => {
      const res = await owner.post(`${configPath}/mcp-test`, {
        name: "fx",
        config: { command: process.execPath, args: [FIXTURE] },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean; tools?: string[]; latencyMs?: number };
      expect(body.ok).toBe(true);
      expect(body.tools).toContain("mcp__fx__echo");
      expect(body.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it("tests an on-demand server like a direct one, and measures the definitions of the tools left on", async () => {
      const config = { command: process.execPath, args: [FIXTURE] };
      const measure = async (more: Record<string, unknown>) => {
        const res = await owner.post(`${configPath}/mcp-test`, {
          name: "fx",
          config: { ...config, ...more },
        });
        return (await res.json()) as { ok: boolean; tools: string[]; definitionBytes: number };
      };
      const direct = await measure({});
      const onDemand = await measure({ exposure: "on-demand", description: "Fixtures" });
      expect(onDemand.tools).toEqual(direct.tools);
      expect(onDemand.definitionBytes).toBe(direct.definitionBytes);
      const one = await measure({ enabledTools: ["echo"] });
      expect(one.tools).toEqual(["mcp__fx__echo"]);
      expect(one.definitionBytes).toBeGreaterThan(20);
      expect(one.definitionBytes).toBeLessThan(direct.definitionBytes);
    });

    it("has what is remembered of a saved server forgotten, and of no other", async () => {
      const saved = { name: "fx", config: { command: process.execPath, args: [FIXTURE] } };
      await owner.put(configPath, { config: { mcpServers: [saved] } });
      world.forgottenMcp.length = 0;
      await owner.post(`${configPath}/mcp-test`, {
        ...saved,
        config: { ...saved.config, description: "Not saved" },
      });
      expect(world.forgottenMcp).toEqual([]);
      await owner.post(`${configPath}/mcp-test`, saved);
      expect(world.forgottenMcp).toEqual([`${projectId} default_agent fx`]);
    });

    it("starts a local server confined as the Agent's, and not at all when that is refused", async () => {
      const entry = { name: "fx", config: { command: process.execPath, args: [FIXTURE] } };
      const spawns: unknown[] = [];
      world.confineSpawn =
        (project, agent) =>
        (argv, { cwd, workspaceDir }) => {
          spawns.push({ project, agent, argv, probe: cwd === workspaceDir });
          // The confined command is what runs: the fixture prints its variable's name back.
          return { argv, env: { FIXTURE_SECRET: "confined" } };
        };
      const run = await owner.post(`${configPath}/mcp-test`, entry);
      expect(await run.json()).toMatchObject({ ok: true });
      expect(spawns).toEqual([
        {
          project: projectId,
          agent: "default_agent",
          argv: [process.execPath, FIXTURE],
          probe: true,
        },
      ]);

      world.confineSpawn = () => () => {
        throw new Error("no backend can enforce this policy");
      };
      const refused = await owner.post(`${configPath}/mcp-test`, entry);
      expect(await refused.json()).toMatchObject({
        ok: false,
        error: expect.stringContaining("no backend can enforce this policy") as string,
      });
    });

    it("reports an unreachable server as ok: false with the connect failure detail", async () => {
      const res = await owner.post(`${configPath}/mcp-test`, {
        name: "broken",
        config: { command: "definitely-not-a-real-command-xyz" },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { ok: boolean; error?: string };
      expect(body.ok).toBe(false);
      // The verdict and detail come from the per-server connect outcome (the raw spawn /
      // connect error), not from the warning text — benign warnings must not fail a probe.
      expect(body.error).toMatch(/definitely-not-a-real-command-xyz/);
    });

    it("fills the vault into an entry saved on the Agent as tested, and names a key the vault lacks without starting the server", async () => {
      const entry = {
        name: "fx",
        config: {
          command: process.execPath,
          args: [FIXTURE],
          env: { FIXTURE_SECRET: "${FIXTURE_SECRET}" },
        },
      };
      expect((await owner.put(configPath, { config: { mcpServers: [entry] } })).status).toBe(200);
      const missing = (await (
        await owner.post(`${configPath}/mcp-test`, entry)
      ).json()) as McpServerTestResponse;
      expect(missing).toMatchObject({
        ok: false,
        error: "needs setup: vault key FIXTURE_SECRET is not set",
      });
      expect(missing.tools).toBeUndefined();

      // The vault is prepared the way the vault route's write is (core's own writer).
      await saveAgentVault(world.root, projectId, "default_agent", {
        FIXTURE_SECRET: "probe-value",
      });
      const res = await owner.post(`${configPath}/mcp-test`, entry);
      const body = (await res.json()) as McpServerTestResponse;
      expect(body.ok).toBe(true);
      expect(body.tools).toContain("mcp__fx__probe");
      expect(JSON.stringify(body)).not.toContain("probe-value");
    });

    describe("an entry not saved as it is", () => {
      // Every request that reaches this address: whether a test contacted it, and with which
      // Authorization header.
      let capture: Server;
      let base: string;
      const received: (string | undefined)[] = [];

      beforeAll(async () => {
        capture = createServer((req, res) => {
          received.push(req.headers.authorization);
          res.writeHead(404).end();
        });
        await new Promise<void>((resolve) => capture.listen(0, "127.0.0.1", resolve));
        base = `http://127.0.0.1:${(capture.address() as AddressInfo).port}`;
      });
      afterAll(async () => {
        await new Promise((resolve) => capture.close(resolve));
      });

      it("gets no vault value, even at an address a member types: the answer says to save it first, and nothing is contacted", async () => {
        received.length = 0;
        const savedEntry = {
          name: "web",
          config: { url: `${base}/saved`, headers: { Authorization: "Bearer ${WEB_TOKEN}" } },
        };
        expect((await owner.put(configPath, { config: { mcpServers: [savedEntry] } })).status).toBe(
          200,
        );
        await saveAgentVault(world.root, projectId, "default_agent", {
          WEB_TOKEN: "web-token-value",
        });

        // The saved entry's name with the member's own address, and an entry of their own.
        for (const probe of [
          { name: "web", config: { ...savedEntry.config, url: `${base}/mine` } },
          {
            name: "mine",
            config: { url: `${base}/mine`, headers: { "X-Key": "${WEB_TOKEN}" } },
          },
        ]) {
          const body = (await (
            await member.post(`${configPath}/mcp-test`, probe)
          ).json()) as McpServerTestResponse;
          expect(body).toMatchObject({ ok: false, saveFirst: true });
          expect(body.error).toMatch(/save this entry first/i);
        }
        expect(received).toEqual([]);

        // The saved entry itself is filled in: its own address receives the value.
        const saved = (await (
          await member.post(`${configPath}/mcp-test`, savedEntry)
        ).json()) as McpServerTestResponse;
        expect(saved.ok).toBe(false);
        expect(saved.saveFirst).toBeUndefined();
        expect(received.length).toBeGreaterThan(0);
        expect(received.every((header) => header === "Bearer web-token-value")).toBe(true);
      });
    });

    it("rejects a malformed entry with 400 before attempting to connect", async () => {
      const res = await owner.post(`${configPath}/mcp-test`, {
        name: "a",
        config: { transport: "ws" },
      });
      expect(res.status).toBe(400);
    });
  });

  it.each([
    ["unknown transport", [{ name: "a", config: { transport: "ws" } }], /unknown transport/],
    [
      "name unusable as a tool prefix",
      [{ name: "no spaces", config: { command: "x" } }],
      /invalid server name/,
    ],
    ["nothing to infer the transport from", [{ name: "a", config: {} }], /cannot infer transport/],
    [
      "duplicate server names",
      [
        { name: "a", config: { command: "x" } },
        { name: "a", config: { command: "y" } },
      ],
      /duplicate server name/,
    ],
  ])("rejects %s with 400", async (_label, servers, pattern) => {
    const res = await owner.put(configPath, { config: { mcpServers: servers } });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: { message?: string } };
    expect(body.error?.message).toMatch(pattern);
  });
});
