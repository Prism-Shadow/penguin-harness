/**
 * The list on Settings › Agent permissions, held against the code that decides. The page answers
 * yes, no or "asks" for each thing an Agent can do under each preset (library/setting/src/web/
 * pages/access/permissions.ts); here the same answers come from a server whose default is that
 * preset: the policy it confines a new conversation with, as the macOS backend turns it into
 * writable folders, and the approval its mode gives the default toolset's own calls.
 *
 * - Given each preset the server ships, every answer of the list is the server's.
 * - Given the same presets with the temporary folders closed, nothing changes.
 *
 * That the kernel holds a command to those folders is plugins/sandbox-seatbelt/test/live.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import { toolCall } from "@prismshadow/penguin-core";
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
import type { ApprovalMode, SessionSandbox } from "../src/api/types.js";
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

const levelOf = (row: NonNullable<SessionSandbox["presets"]>[number]) => ({
  mode: row.mode,
  network: row.network,
  approval: row.approvalMode,
});
