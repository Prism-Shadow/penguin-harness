/**
 * Root `@Module()` Test Main for `packages/server`.
 *
 * Links all 27 library `*TestModule` enrichers into a single deterministic topological lift chain
 * via `@prismshadow/penguin-testing`, and adds server-owned minimal system-edge replacements
 * (`ConsoleLog`, `SystemClock`, offline `UpdateCheckService`, `RevealService`, and
 * `DefaultMessagingTuning`).
 *
 * `serverLiftChain` is resolved once at module load with top-level `await` so synchronous
 * callers like `replacementsFor()` remain compatible with existing test files.
 */
import { fileURLToPath } from "node:url";
import { Bind, Module, wire, type ModuleClass } from "@prismshadow/penguin-core/kernel";
import { sinkLog } from "@prismshadow/penguin-library-log";
import type {
  ComposeLiftChainOptions,
  NodeReplacement,
  TestEnricher,
} from "@prismshadow/penguin-testing";
import { collectEdgeReplacements, composeLiftChain } from "@prismshadow/penguin-testing";
import { ConsoleLog, SystemClock } from "../src/hmr/capabilities.js";
import { DefaultMessagingTuning } from "../src/runtime/messaging/module.js";
import { RevealService } from "../src/services/reveal-path.js";
import { UpdateCheckService } from "../src/services/update-check-service.js";
import { AgentApiTestModule } from "../../../library/agent-api/test/testing.js";
import { AgentTestModule } from "../../../library/agent/test/testing.js";
import { AuthTestModule, type AuthTestOptions } from "../../../library/auth/test/testing.js";
import { CliTestModule } from "../../../library/cli/test/testing.js";
import { DbTestModule } from "../../../library/db/test/testing.js";
import { DocsTestModule } from "../../../library/docs/test/testing.js";
import { HttpTestModule } from "../../../library/http/test/testing.js";
import { LogTestModule } from "../../../library/log/test/testing.js";
import { MachineTestModule } from "../../../library/machine/test/testing.js";
import {
  MessagingTestModule,
  type MessagingTestOptions,
} from "../../../library/messaging/test/testing.js";
import { ModelTestModule } from "../../../library/model/test/testing.js";
import { ObservabilityTestModule } from "../../../library/observability/test/testing.js";
import { OrganizationTestModule } from "../../../library/organization/test/testing.js";
import {
  PlatformTestModule,
  type PlatformTestOptions,
} from "../../../library/platform/test/testing.js";
import { PluginTestModule, type PluginTestOptions } from "../../../library/plugin/test/testing.js";
import { PrincipalTestModule } from "../../../library/principal/test/testing.js";
import { ProjectTestModule } from "../../../library/project/test/testing.js";
import { SandboxTestModule } from "../../../library/sandbox/test/testing.js";
import { ScopeTestModule } from "../../../library/scope/test/testing.js";
import { SessionTestModule } from "../../../library/session/test/testing.js";
import { SettingTestModule } from "../../../library/setting/test/testing.js";
import { SysTestModule } from "../../../library/sys/test/testing.js";
import { TerminalTestModule } from "../../../library/terminal/test/testing.js";
import { ToolchainTestModule } from "../../../library/toolchain/test/testing.js";
import { TraceTestModule } from "../../../library/trace/test/testing.js";
import { WorkbenchTestModule } from "../../../library/workbench/test/testing.js";
import { WorkspaceTestModule } from "../../../library/workspace/test/testing.js";

/** Combined minimal edge-override options understood by {@link ServerTestMain} and its children. */
export interface ServerTestOptions
  extends AuthTestOptions, PlatformTestOptions, PluginTestOptions, MessagingTestOptions {
  /** Test double: update-check service with a stubbed fetch/clock; defaults to offline. */
  updateCheck?: UpdateCheckService;
  /** Test double: the desktop reveal, so a test never opens a file manager. */
  reveal?: (filePath: string) => Promise<void>;
  /** Test hook: the Telegram connector's poll backoff (tests collapse it to zero). */
  telegramRetryDelayMs?: (failures: number) => number;
  /** Test hook: how long the QQ connector withholds its coalesced tail. */
  qqTailFlushMs?: number;
  /** Test hook: the bridge's pace between a per-line reply's messages. */
  messagingLineDelayMs?: number;
  /** Test hook: one binding's inbound image budget. */
  messagingInboundImageBudgetBytes?: number;
  /** Test hook: how long an attachment waits for the rest of its message (defaults to 0). */
  messagingInboundQuietMs?: number;
  /** Test hook: the WeChat poll loop's backoff (tests collapse it to zero). */
  wechatRetryDelayMs?: (failures: number) => number;
  /** Per-test node replacements applied after library and server edge replacements. */
  nodes?: ReadonlyArray<readonly [ModuleClass, object]>;
  log?: (line: string) => void;
  now?: () => Date;
}

/** The update check a test app gets unless the test supplies one: every lookup is unreachable. */
function offlineUpdateCheck(): UpdateCheckService {
  return wire(UpdateCheckService, {
    http: { fetch: () => Promise.reject(new TypeError("fetch failed: test apps have no network")) },
    env: {},
    clock: { now: () => new Date() },
  });
}

@Module({
  children: [
    AgentApiTestModule,
    AgentTestModule,
    AuthTestModule,
    CliTestModule,
    DbTestModule,
    DocsTestModule,
    HttpTestModule,
    LogTestModule,
    MachineTestModule,
    MessagingTestModule,
    ModelTestModule,
    ObservabilityTestModule,
    OrganizationTestModule,
    PlatformTestModule,
    PluginTestModule,
    PrincipalTestModule,
    ProjectTestModule,
    SandboxTestModule,
    ScopeTestModule,
    SessionTestModule,
    SettingTestModule,
    SysTestModule,
    TerminalTestModule,
    ToolchainTestModule,
    TraceTestModule,
    WorkbenchTestModule,
    WorkspaceTestModule,
  ],
})
export class ServerTestMain {
  @Bind("default") readonly default: TestEnricher<ServerTestOptions> = {
    domain: "packages/server",
    edgeReplacements: (opts) => {
      const out: NodeReplacement[] = [];
      if (opts.log) out.push([ConsoleLog, sinkLog(opts.log)]);
      if (opts.now) out.push([SystemClock, { now: opts.now }]);
      out.push([UpdateCheckService, opts.updateCheck ?? offlineUpdateCheck()]);
      if (opts.reveal) out.push([RevealService, { reveal: opts.reveal }]);
      const tuning: Record<string, unknown> = {};
      if (opts.messagingLineDelayMs !== undefined) tuning.lineDelayMs = opts.messagingLineDelayMs;
      if (opts.messagingInboundImageBudgetBytes !== undefined) {
        tuning.inboundImageBudgetBytes = opts.messagingInboundImageBudgetBytes;
      }
      if (opts.qqTailFlushMs !== undefined) tuning.qqTailFlushMs = opts.qqTailFlushMs;
      tuning.inboundQuietMs = opts.messagingInboundQuietMs ?? 0;
      if (opts.telegramRetryDelayMs) tuning.retryDelayMs = opts.telegramRetryDelayMs;
      if (opts.wechatRetryDelayMs) tuning.retryDelayMs = opts.wechatRetryDelayMs;
      if (Object.keys(tuning).length > 0) out.push([DefaultMessagingTuning, tuning]);
      return out;
    },
  };
}

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const liftOptions: ComposeLiftChainOptions = { repoRoot };

/**
 * Layer 1 lift chain booted once per worker so `serverEdgeReplacements()` and
 * `replacementsFor()` remain synchronous.
 */
export const serverLiftChain = await composeLiftChain<ServerTestOptions>(
  [ServerTestMain],
  "default",
  liftOptions,
);

/**
 * Collect library + server edge replacements in deterministic topological order,
 * then apply any explicit per-test `opts.nodes` overrides so they always win last.
 */
export function serverEdgeReplacements(
  opts: ServerTestOptions,
  ctx: { readonly root?: string } = {},
): NodeReplacement[] {
  const byClass = new Map<ModuleClass, object>(collectEdgeReplacements(serverLiftChain, opts, ctx));
  for (const [cls, replacement] of opts.nodes ?? []) byClass.set(cls, replacement);
  return [...byClass.entries()];
}
