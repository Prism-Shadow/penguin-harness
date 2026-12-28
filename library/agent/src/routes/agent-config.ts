/**
 * Agent config routes (reads/writes system_config.yaml and AGENTS.md):
 * GET|PUT /api/projects/:p/agents/:a/config, plus POST …/config/reset to adopt the
 * current default config (keeps only name/description/version — the config-side
 * analogue of a skill update), POST …/config/kernel-update to smart-merge up to the
 * current defaults generation (customizations kept), and POST …/config/mcp-test to
 * probe one MCP Server entry's reachability. Members can read and write (unrestricted).
 *
 * Moved from the server (http/routes/agent-config.ts); the server's AgentRoutes component
 * still wires these (services/agent-routes.ts).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import {
  McpToolProvider,
  SIGN_IN_REQUIRED,
  collectVaultRefs,
  loadAgentVault,
  resolveMCPServer,
} from "@prismshadow/penguin-core";
import type { AgentAssembly, MCPServerConfig, SpawnConfiner } from "@prismshadow/penguin-core";
import type {
  AgentConfigResponse,
  AgentConfigUpdateRequest,
  AgentKernelUpdateResponse,
  McpServerTestResponse,
} from "../types.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import {
  badRequest,
  optionalString,
  readJson,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import { canonicalJson } from "../canonical-json.js";
import type { AgentRoutesSessions } from "../ports.js";
import type { AgentConfig } from "../contract.js";
import type { Access } from "@prismshadow/penguin-library-project";

/** What this route group reaches — bound by its module (src/modules). */
export interface AgentConfigRouteDeps {
  agentConfigService: AgentConfig;
  manager: Pick<AgentRoutesSessions, "activeCountForAgent" | "invalidateAgentRuntimes">;
  access: Access;
  /** Signs out of those of the named MCP servers that an edit removed or moved. */
  mcpSignIn: {
    entriesEdited(projectId: string, agentId: string, names: readonly string[]): Promise<void>;
  };
  /** The credentials a Session would use, so that a test answers what a Session would meet. */
  mcpAuth: NonNullable<AgentAssembly["mcpAuth"]>;
  /** The data root, for the Agent's vault the mcp-test probe fills an entry's references from. */
  config: Pick<Config, "root">;
  /**
   * What a new Session of the Agent is confined by; the mcp-test probe starts a local server
   * under the same. Null = nothing confines it.
   */
  confineSpawn: (projectId: string, agentId: string) => SpawnConfiner | null;
  /** Forgets what is remembered of the tools of one of the Agent's on-demand MCP servers. */
  forgetMcpCatalog: (projectId: string, agentId: string, server: string) => void;
}

/** Ceiling on a single mcp-test probe's connect budget (an entry may configure minutes). */
const MCP_TEST_TIMEOUT_CAP_MS = 30_000;

/** The mcp-test answer to an entry that reads the vault and is not saved as it is. */
const MCP_TEST_SAVE_FIRST =
  "Save this entry first, then test it: an entry that reads values from the agent's vault is tested only as it is saved.";

export function agentConfigRoutes(deps: AgentConfigRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    // Id validation happens before any path construction: prevents agentId path traversal for cross-Project privilege escalation.
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const view = await deps.agentConfigService.getConfig(projectId, agentId);
    return c.json({
      ...view,
      activeSessionCount: deps.manager.activeCountForAgent(projectId, agentId),
    } satisfies AgentConfigResponse);
  });

  app.put("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const body = await readJson(c);
    const req: AgentConfigUpdateRequest = {};
    const agentsMd = optionalString(body, "agentsMd", { label: "agentsMd" });
    if (agentsMd !== undefined) req.agentsMd = agentsMd;
    if (body.config !== undefined) {
      if (body.config === null || typeof body.config !== "object" || Array.isArray(body.config)) {
        throw badRequest("config must be an object.");
      }
      req.config = body.config as AgentConfigUpdateRequest["config"];
    }
    if (body.expected !== undefined) {
      const expected = body.expected as AgentConfigUpdateRequest["expected"] | null;
      if (!Array.isArray(expected?.mcpServers)) {
        throw badRequest("expected.mcpServers must be an array.");
      }
      req.expected = { mcpServers: expected.mcpServers };
    }
    // Fine-grained validation (numeric ranges / enums) is done inside agent-config-service.
    const { mcpServersEdited } = await deps.agentConfigService.updateConfig(
      projectId,
      agentId,
      req,
    );
    // Agent State normally needs no invalidation — core re-reads it into the next model
    // context itself, the hook switch included. The switch is still the exception: its
    // saved feedback promises the next turn, and a conversation that is running would
    // otherwise keep its hooks until its next compaction.
    if (req.config?.hooks !== undefined) {
      deps.manager.invalidateAgentRuntimes(projectId, agentId);
    }
    if (mcpServersEdited.length > 0) {
      await deps.mcpSignIn.entriesEdited(projectId, agentId, mcpServersEdited);
    }
    const view = await deps.agentConfigService.getConfig(projectId, agentId);
    return c.json({
      ...view,
      activeSessionCount: deps.manager.activeCountForAgent(projectId, agentId),
    } satisfies AgentConfigResponse);
  });

  // Probe one MCP Server entry: connect + discover tools with the entry's own
  // connectTimeoutMs, then close. Runs server-side on purpose — stdio servers spawn on
  // this host, exactly where Sessions run them, and browser-origin HTTP probes would
  // stumble over CORS. A malformed entry is a 400 (same resolver as PUT validation); an
  // unreachable server is a normal `{ ok: false }` result carrying the collected warning
  // (connect error, timeout, stderr tail). The response never echoes the config, and nothing
  // is written to the Agent State.
  //
  // Vault values (the user's rule): an entry's `${KEY}` references are filled in from the
  // Agent's vault only when the entry is one saved on the Agent exactly as tested — same name,
  // same config. Whoever may call this route can type any address, and a probe must not send a
  // vault value anywhere a saved entry does not already send it. A new or changed entry that
  // references the vault is answered `{ ok: false, saveFirst: true }` with nothing filled in and
  // nothing contacted; a saved one is filled in as a Session would, and a key the vault lacks
  // answers `{ ok: false }` naming the key, again with nothing contacted.
  app.post("/mcp-test", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const body = await readJson(c);
    if (typeof body.name !== "string" || body.name.length === 0) {
      throw badRequest("name must be a non-empty string.");
    }
    if (body.config === null || typeof body.config !== "object" || Array.isArray(body.config)) {
      throw badRequest("config must be an object.");
    }
    const entry = { name: body.name, config: body.config } as MCPServerConfig;
    let resolved;
    try {
      resolved = resolveMCPServer(entry);
    } catch (err) {
      throw badRequest(err instanceof Error ? err.message : String(err));
    }
    const saved = (await deps.agentConfigService.getConfig(projectId, agentId)).config.mcpServers;
    const asSaved = saved.some(
      (s) => s.name === entry.name && canonicalJson(s.config) === canonicalJson(entry.config),
    );
    if (!asSaved && collectVaultRefs(entry.config).length > 0) {
      return c.json({
        ok: false,
        saveFirst: true,
        error: MCP_TEST_SAVE_FIRST,
      } satisfies McpServerTestResponse);
    }
    // Whoever tests a saved server wants to know what it is now: its Sessions ask it anew too.
    if (asSaved) deps.forgetMcpCatalog(projectId, agentId, entry.name);
    // A probe must not hold a request open arbitrarily long (the bulk test walks every
    // server sequentially): the entry's own connect budget applies, capped for testing.
    if (resolved.connectTimeoutMs > MCP_TEST_TIMEOUT_CAP_MS) {
      entry.config = { ...entry.config, connectTimeoutMs: MCP_TEST_TIMEOUT_CAP_MS };
    }
    // An on-demand server is tested as a direct one: that is what lists its tools, and what
    // measures the room they would take in every request.
    entry.config = { ...entry.config, exposure: "direct" };
    const warnings: string[] = [];
    // A fresh empty directory stands in for the Session Workspace (a new session's
    // temporary workspace is exactly that), so a stdio server that resolves relative
    // paths behaves like it will at runtime — not like the server process's own cwd.
    const workspaceDir = await mkdtemp(join(tmpdir(), "penguin-mcp-test-"));
    const provider = new McpToolProvider([entry], {
      workspaceDir,
      confineSpawn: () => deps.confineSpawn(projectId, agentId),
      // Only a saved entry is given the vault (see above); any other reaches here without a
      // reference, so an empty vault changes nothing for it.
      vault: asSaved ? await loadAgentVault(deps.config.root, projectId, agentId) : {},
      warn: (m) => warnings.push(m),
      // Bound to name and address: an entry that was changed for the test gets no token.
      auth: (server) => deps.mcpAuth({ projectId, agentId }, server),
    });
    const startedAt = Date.now();
    try {
      const tools = await provider.listTools();
      const latencyMs = Date.now() - startedAt;
      // Verdict comes from the connect outcome itself, not from the warning count:
      // benign warnings (a tool listed twice / an LLM-unusable tool name) must not
      // report a healthy server as failed.
      const outcome = provider.connectResults()[0];
      if (outcome === undefined || outcome.status !== "completed") {
        return c.json({
          ok: false,
          error:
            outcome?.error_message ??
            (warnings.length > 0 ? warnings.join("; ") : "connect failed"),
          ...(outcome?.error_code === SIGN_IN_REQUIRED ? { signInRequired: true } : {}),
          latencyMs,
        } satisfies McpServerTestResponse);
      }
      return c.json({
        ok: true,
        tools: tools.map((t) => t.name),
        latencyMs,
        definitionBytes: Buffer.byteLength(
          JSON.stringify(
            tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
          ),
        ),
      } satisfies McpServerTestResponse);
    } finally {
      await provider.close();
      void rm(workspaceDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  // Smart-merge the config up to the current defaults generation (see
  // AgentConfigService.kernelUpdate): non-destructive sibling of /reset, same member-level
  // authorization as /reset and PUT. Responds with the merge report (advanced / kept tabs +
  // the new stamp); the client re-GETs the config for the fresh values.
  app.post("/kernel-update", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const result = await deps.agentConfigService.kernelUpdate(projectId, agentId);
    return c.json(result satisfies AgentKernelUpdateResponse);
  });

  // Overwrite system_config.yaml with the current defaults (see AgentConfigService.resetConfig
  // for the exact semantics); same authorization as PUT, and responds like GET/PUT with the
  // fresh config so the client can refresh in place.
  app.post("/reset", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const { config } = await deps.agentConfigService.getConfig(projectId, agentId);
    await deps.agentConfigService.resetConfig(projectId, agentId);
    await deps.mcpSignIn.entriesEdited(
      projectId,
      agentId,
      config.mcpServers.map((server) => server.name),
    );
    // The defaults carry no `hooks` section, so a reset can switch hooks back on; cached
    // runtimes are rebuilt for the same reason a switch write rebuilds them (see the PUT
    // above).
    deps.manager.invalidateAgentRuntimes(projectId, agentId);
    const view = await deps.agentConfigService.getConfig(projectId, agentId);
    return c.json({
      ...view,
      activeSessionCount: deps.manager.activeCountForAgent(projectId, agentId),
    } satisfies AgentConfigResponse);
  });

  return app;
}
