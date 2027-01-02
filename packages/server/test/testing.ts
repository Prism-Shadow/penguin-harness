/**
 * Root `@Module()` Test Main for `packages/server`.
 *
 * Links the 6 library `*TestModule` enrichers that own system-edge replacements
 * (`Auth`, `Log`, `Messaging`, `Platform`, `Plugin`, `Sys`) into a single deterministic lift chain
 * via `@prismshadow/penguin-testing`, and adds server-owned minimal system-edge replacements
 * (offline `UpdateCheckService`, `RevealService`, and `DefaultMessagingTuning`).
 *
 * `serverLiftChain` is resolved once at module load with top-level `await` so synchronous
 * callers like `replacementsFor()` remain compatible with existing test files.
 */
import { Bind, Module, wire, type ModuleClass } from "@prismshadow/penguin-core/kernel";
import type { NodeReplacement, TestEnricher } from "@prismshadow/penguin-testing";
import { collectEdgeReplacements, composeLiftChain } from "@prismshadow/penguin-testing";
import { DefaultMessagingTuning } from "../src/runtime/messaging/module.js";
import { RuntimeDocsBundleLocator } from "../src/platform.js";
import { RevealService } from "../src/services/reveal-path.js";
import { UpdateCheckService } from "../src/services/update-check-service.js";
import { AuthTestModule, type AuthTestOptions } from "../../../library/auth/test/testing.js";
import { LogTestModule, type LogTestOptions } from "../../../library/log/test/testing.js";
import {
  MessagingTestModule,
  type MessagingTestOptions,
} from "../../../library/messaging/test/testing.js";
import {
  PlatformTestModule,
  type PlatformTestOptions,
} from "../../../library/platform/test/testing.js";
import { PluginTestModule, type PluginTestOptions } from "../../../library/plugin/test/testing.js";
import { SysTestModule, type SysTestOpts } from "../../../library/sys/test/testing.js";

/** Combined minimal edge-override options understood by {@link ServerTestMain} and its children. */
export interface ServerTestOptions
  extends
    AuthTestOptions,
    LogTestOptions,
    MessagingTestOptions,
    PlatformTestOptions,
    PluginTestOptions,
    SysTestOpts {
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
  /** Opt in to syncing the checkout's 699-file docs-bundle into `$PENGUIN_HOME/docs` at boot. */
  syncDocs?: boolean;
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
    AuthTestModule,
    LogTestModule,
    MessagingTestModule,
    PlatformTestModule,
    PluginTestModule,
    SysTestModule,
  ],
})
export class ServerTestMain {
  @Bind("default") readonly default: TestEnricher<ServerTestOptions> = {
    domain: "packages/server",
    edgeReplacements: (opts, ctx) => {
      const out: NodeReplacement[] = [];
      out.push([UpdateCheckService, opts.updateCheck ?? offlineUpdateCheck()]);
      if (opts.syncDocs !== true) {
        out.push([
          RuntimeDocsBundleLocator,
          { dataRoot: () => ctx.root ?? "", serverPackageDir: () => null },
        ]);
      }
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

/**
 * Layer 1 lift chain booted once per worker so `serverEdgeReplacements()` and
 * `replacementsFor()` remain synchronous.
 */
export const serverLiftChain = await composeLiftChain<ServerTestOptions>(
  [ServerTestMain],
  "default",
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
