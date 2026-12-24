/**
 * The list on Settings › Agent permissions, held against the code that decides. The page answers
 * yes, no or "asks" for each thing an Agent can do under each preset (library/setting/src/web/
 * pages/access/permissions.ts); here the same answers come from a server whose default is that
 * preset: the policy it confines a new conversation with, as the macOS backend turns it into
 * writable folders, and the approval its mode gives the default toolset's own calls.
 *
 * - Given each preset the server ships, every answer of the list is the server's.
 * - Given the same presets with the temporary folders closed, nothing changes.
 * - Given any settings and any change to them, the page asks first exactly when the server then
 *   lets an Agent do something it held before (guard.ts).
 * - Given the settings the sandbox and its backends ship, the page has sorted every field of them.
 *
 * That the kernel holds a command to those folders is plugins/sandbox-seatbelt/test/live.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { readPluginTable, toolCall } from "@prismshadow/penguin-core";
import type { SandboxPolicy } from "@prismshadow/penguin-core/plugin";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { SandboxService } from "@prismshadow/penguin-library-sandbox/service";
import {
  ApprovalRegistry,
  makeApprove,
} from "@prismshadow/penguin-library-session/runtime/approvals";
import { defaultSystemConfig } from "../../core/src/state/default-config.js";
import { writableRoots } from "../../../plugins/sandbox-seatbelt/src/index.js";
import {
  permissionsOf,
  type Answer,
  type Permissions,
  type Start,
} from "../../../library/setting/src/web/pages/access/permissions.js";
import { FIELDS, looser } from "../../../library/setting/src/web/pages/access/guard.js";
import type {
  ApprovalMode,
  PluginConfigEntry,
  PluginConfigResponse,
  SessionSandbox,
} from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const WORKSPACE = "/made-up/work/project";
const ELSEWHERE = "/made-up/home/letters";

/** A backend that does everything the macOS one says it does. */
function ableBackend(): PluginHost {
  const dimensions = ["fs-write", "network", "network-local", "mask-paths", "closed-temp"];
  const host = new PluginHost();
  host.use({
    specifier: "permissions-test-backend",
    replaces: [],
    modules: [
      {
        manifest: parseManifest({
          name: "PermissionsTestBackend",
          requires: {},
          provides: {},
          contributes: {
            "SandboxModule.providers": [{ id: "able.provider", name: "able", dimensions }],
          },
          children: [],
        }),
        create: () => ({
          api: {},
          bind: {
            "able.provider": {
              dimensions,
              confine: (argv: readonly string[]) => ({
                argv: [...argv],
                enforcement: "full" as const,
                denialSignatures: [],
                runnerFailureRules: [],
              }),
            },
          },
        }),
      },
    ],
  });
  return host;
}

const tools = defaultSystemConfig().tools?.builtin ?? [];
const permissionOfTool = (name: string) => tools.find((tool) => tool.name === name)?.permission;

/** What the approval boundary does with a call of the default toolset, under `mode`. */
async function decided(mode: ApprovalMode, name: string): Promise<Answer> {
  expect(permissionOfTool(name), `${name} is no default tool`).toBeDefined();
  const registry = new ApprovalRegistry();
  let asked = false;
  const answer = makeApprove({
    getMode: () => mode,
    toolPermission: permissionOfTool,
    registry,
    publishRequest: ({ toolCall: call }) => {
      asked = true;
      registry.decide(call.payload.tool_call_id, "allow");
    },
  })(toolCall({ toolCallId: "call-1", name, arguments: "{}" }));
  const decision = await answer;
  if (asked) return "ask";
  return decision === "allow" ? "yes" : "no";
}

describe("the permission list says what the server does", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;
  let owner: ReturnType<typeof apiClient>;
  let sandbox: SandboxService;
  let projectId: string;

  beforeAll(async () => {
    t = await createTestApp({ plugins: ableBackend() });
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    owner = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
    sandbox = t.deps.tree.api<SandboxService>("SandboxModule", "sandbox");
    await sandbox.whenReady();
    const made = await owner.post("/api/projects", { projectId: "owner-list", name: "list" });
    projectId = ((await made.json()) as { project: { projectId: string } }).project.projectId;
  }, 60_000);
  afterAll(() => t.cleanup());

  /** What new conversations start with, as the page reads it, once `values` are saved. */
  async function startAfter(values: Record<string, unknown>): Promise<SessionSandbox> {
    const saved = await admin.put("/api/admin/plugin-config", {
      name: "sandbox",
      values: { enabled: true, ...values },
    });
    expect(saved.status).toBe(200);
    const res = await owner.get(`/api/projects/${projectId}/chat-defaults`);
    return ((await res.json()) as { sandbox: SessionSandbox }).sandbox;
  }

  /** The list's answers, from the policy and the approval that hold such a conversation. */
  async function enforced(reported: SessionSandbox): Promise<Permissions> {
    const mode = reported.defaultApprovalMode ?? "allow-all";
    const settings = sandbox.currentSettings();
    const policy: SandboxPolicy = { ...settings, workspaceRoot: WORKSPACE };
    const full = settings.mode === "danger-full-access";
    const roots = writableRoots(policy);
    const where = async (open: boolean, tool: string): Promise<Answer> => {
      const answer = await decided(mode, tool);
      return open ? answer : "no";
    };
    const network = settings.network ?? "open";
    return {
      // The macOS and Linux backends keep no file from being read but the hidden ones. The page says
      // in a line of its own that the WSL one hides the Windows drives.
      readWorkspace: await where(true, "read_file"),
      readComputer: await where(true, "read_file"),
      changeWorkspace: await where(full || roots.includes(WORKSPACE), "write_file"),
      changeComputer: await where(full || roots.includes(ELSEWHERE), "write_file"),
      // `read_file` takes a web address, in a process held like a command.
      online: await where(network === "open", "read_file"),
      local: await where(network !== "none", "read_file"),
      run: await where(true, "exec_command"),
    };
  }

  const pageStart = (reported: SessionSandbox): Start => ({
    mode: reported.mode,
    network: reported.network,
    approval: reported.defaultApprovalMode ?? "allow-all",
    hidesPaths: reported.masksPaths === true,
    closedTemp: reported.closedTemp === true,
    refused: reported.refusesCommands === true,
  });

  const SHIPPED = [
    "full-access",
    "always-ask",
    "workspace-write",
    "read-only",
    "workspace-write-ask",
    "denied-all",
  ];

  it("knows every preset the server ships", async () => {
    const { presets } = await startAfter({ defaultPreset: "full-access" });
    expect(presets?.map((p) => p.id)).toEqual(SHIPPED);
  });

  for (const writableTemp of [true, false]) {
    it.each(SHIPPED)(`answers %s as it is enforced, temp open: ${writableTemp}`, async (id) => {
      const reported = await startAfter({ defaultPreset: id, writableTemp });
      const row = reported.presets!.find((p) => p.id === id)!;
      const list = permissionsOf({ ...pageStart(reported), ...levelOf(row) });
      expect(list).toEqual(await enforced(reported));
      // The column of a preset not in use is worked out from its row alone.
      expect(permissionsOf(pageStart(reported))).toEqual(list);
    });
  }
});

/** The answers from the tightest to the most open. */
const OPEN: readonly Answer[] = ["no", "ask", "yes"];

describe("the page asks before every change that holds an Agent less", () => {
  it("has sorted every field the sandbox and its backends ship", () => {
    const shipped = ["bwrap", "seatbelt", "dsh", "wsl"].flatMap((name) => {
      const dir = path.resolve(import.meta.dirname, `../../../plugins/sandbox-${name}`);
      const table = readPluginTable(dir);
      if (table === null) throw new Error(`${dir} has no ifaces.json: build the plugin first`);
      return Object.values(table.manifests).flatMap(
        (m) => (m.contributes?.["PluginConfigProvider.groups"] ?? []) as unknown as Group[],
      );
    });
    expect(shipped).toHaveLength(4);
    for (const { id, properties } of shipped) {
      expect(Object.keys(FIELDS[id] ?? {}).sort(), id).toEqual(Object.keys(properties).sort());
    }
  });

  describe("on a server", () => {
    let t: TestApp;
    let admin: ReturnType<typeof apiClient>;
    let sandbox: SandboxService;
    let owner: ReturnType<typeof apiClient>;
    let defaults: string;
    beforeAll(async () => {
      t = await createTestApp({ plugins: ableBackend() });
      admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      owner = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
      const made = await owner.post("/api/projects", { projectId: "owner-list", name: "list" });
      const { project } = (await made.json()) as { project: { projectId: string } };
      defaults = `/api/projects/${project.projectId}/chat-defaults`;
      sandbox = t.deps.tree.api<SandboxService>("SandboxModule", "sandbox");
      await sandbox.whenReady();
    }, 60_000);
    afterAll(() => t.cleanup());

    it("has sorted every field of the sandbox's own settings", async () => {
      const { configuration } = await save({ enabled: true });
      expect(Object.keys(FIELDS.sandbox!).sort()).toEqual(
        Object.keys(configuration.properties).sort(),
      );
    });

    async function save(values: Record<string, unknown>): Promise<PluginConfigEntry> {
      const res = await admin.put("/api/admin/plugin-config", { name: "sandbox", values });
      expect(res.status, JSON.stringify(values)).toBe(200);
      return ((await res.json()) as PluginConfigResponse).plugins.find(
        (e) => e.name === "sandbox",
      )!;
    }

    /** What the server holds now: what a person's and an unwatched conversation may do, and more. */
    async function held() {
      const settings = sandbox.currentSettings();
      const start = (await (await owner.get(defaults)).json()) as { sandbox: SessionSandbox };
      const approval = start.sandbox.defaultApprovalMode ?? "allow-all";
      const full = settings.mode === "danger-full-access";
      const roots = writableRoots({ ...settings, workspaceRoot: WORKSPACE });
      const network = settings.network ?? "open";
      const may = async (mode: ApprovalMode) => [
        await decided(mode, "read_file"),
        await decided(mode, "exec_command"),
        full || roots.includes(WORKSPACE) ? await decided(mode, "write_file") : "no",
        full || roots.includes(ELSEWHERE) ? await decided(mode, "write_file") : "no",
        network === "open" ? await decided(mode, "read_file") : "no",
        network !== "none" ? await decided(mode, "read_file") : "no",
      ];
      return [...(await may(approval)), ...(await may("allow-all"))] as Answer[];
    }

    const cells = (name: string, mode: string, network: string, approvalMode: string) => ({
      name,
      enabled: true,
      mode,
      network,
      approvalMode,
    });
    const ROWS = {
      "read-only": cells("Read only", "read-only", "none", "always-ask"),
      $added: { mine: cells("Mine", "workspace-write", "local", "read-only") },
    };
    const WIDER = {
      "read-only": cells("Read only", "workspace-write", "open", "allow-all"),
      $added: { mine: cells("Mine", "danger-full-access", "local", "allow-all") },
    };
    const RESET = { enabled: true, defaultPreset: "read-only", presets: null };
    const HOLDING = { maskPaths: ["/made-up/a", "/made-up/b"], writableTemp: false };
    const states: Record<string, unknown>[] = [
      ...[
        "full-access",
        "always-ask",
        "workspace-write",
        "read-only",
        "workspace-write-ask",
        "denied-all",
      ].map((defaultPreset) => ({ defaultPreset, ...HOLDING })),
      { defaultPreset: "read-only", presets: ROWS, ...HOLDING },
      { defaultPreset: "mine", presets: ROWS, ...HOLDING },
      { defaultPreset: "workspace-write", maskPaths: [], writableTemp: true },
      { enabled: false, defaultPreset: "read-only", ...HOLDING },
    ];
    const updates: Record<string, unknown>[] = [
      ...states.slice(0, 6).map(({ defaultPreset }) => ({ defaultPreset })),
      ...states.slice(0, 6).map(({ defaultPreset }) => ({ enabled: true, defaultPreset })),
      { enabled: false },
      { enabled: true },
      { writableTemp: true },
      { writableTemp: false },
      { maskPaths: [] },
      { maskPaths: ["/made-up/a"] },
      { maskPaths: ["/made-up/a", "/made-up/c"] },
      { maskPaths: ["/made-up/b", "/made-up/a"] },
      { maskPaths: ["/made-up/a", "/made-up/b", "/made-up/c"] },
      { presets: ROWS },
      { presets: WIDER },
      { presets: WIDER, defaultPreset: "mine" },
      { presets: ROWS, defaultPreset: "mine", maskPaths: ["/made-up/b"] },
    ];

    it.each(states.map((s) => [JSON.stringify(s), s] as const))(
      "whatever is changed from %s",
      async (_, state) => {
        for (const update of updates) {
          // A default that is no row of the table is refused.
          const table = (update.presets ?? state.presets) as typeof ROWS | undefined;
          if ((update.defaultPreset ?? state.defaultPreset) === "mine" && !table?.$added.mine)
            continue;
          await save(RESET);
          const entry = await save(state);
          const before = await held();
          const { values } = await save(update);
          const after = await held();
          const was = entry.values;
          const opened =
            after.some((a, i) => OPEN.indexOf(a) > OPEN.indexOf(before[i]!)) ||
            (was.writableTemp === false && values.writableTemp !== false) ||
            ((was.maskPaths ?? []) as string[]).some(
              (p) => !((values.maskPaths ?? []) as string[]).includes(p),
            );
          expect(looser(entry, update) !== null, JSON.stringify(update)).toBe(opened);
        }
      },
      60_000,
    );
  });
});

interface Group {
  id: string;
  properties: Record<string, unknown>;
}

const levelOf = (row: NonNullable<SessionSandbox["presets"]>[number]) => ({
  mode: row.mode,
  network: row.network,
  approval: row.approvalMode,
});
