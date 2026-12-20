/**
 * @prismshadow/penguin-core — public entry point for the PenguinHarness core SDK.
 *
 * Re-exports the AMSP records (types, guards, builders and markers, from `@prismshadow/amsp`), and
 * exports the three interface contracts (Human/LLM/Environment) and the runtime entry points for
 * Agent / Session / context_engine along with their submodules (state / llm / environment / trace).
 *
 * Typical usage:
 *
 * ```ts
 * const agent = await createAgent({ agentId: "default_agent" });
 * // A model reference is always the (provider, model_id) pair; omit both for the Project default.
 * const session = await agent.createSession({ workspaceDir, provider, modelId });
 * for await (const output of session.run([userText("...")])) { ... }
 * ```
 */

import type { BuildInfo } from "./version-info.js";
import { resolveBuildInfo } from "./internal/build-info.js";

// Protocol and interface contracts (foundation). The records and markers live in @prismshadow/amsp;
// rejected-images is the engine's fallback for a request whose images the provider refused.
export * from "@prismshadow/amsp/records";
export * from "@prismshadow/amsp/markers";
export * from "./engine/rejected-images.js";
export * from "./interfaces/index.js";
// Build/harness identity: not an interface contract, so it sits outside interfaces/ (see version-info.ts).
export type * from "./version-info.js";

// Only the default server port leaves internal: the CLI / server default-port source of truth.
export { DEFAULT_DEV_SERVER_PORT, DEFAULT_SERVER_PORT } from "./internal/ports.js";
export {
  SERVER_RESTART_EXIT_CODE,
  isServerShutdownAbort,
  serverShutdownAbortReason,
} from "./internal/server-lifecycle.js";
// Whether a command-policy pattern compiles here: the server's save check and its read of the
// policy ask the same question the matcher does.
export { commandPolicyPatternError } from "./internal/command-policy-pattern.js";
// The oldest Node the server and the CLI start on, checked at each entry.
export { NODE_FLOOR, meetsNodeFloor, nodeFloorRefusal } from "./node-floor.js";

// Submodules
export * from "./state/index.js";
export * from "./llm/index.js";
export * from "./environment/index.js";
export {
  registerHostToolGuard,
  registerHostToolsProvider,
} from "./environment/tools/host-tools.js";
export type {
  HostToolContext,
  HostToolGuard,
  HostToolGuardDecision,
  HostToolGuardInput,
  HostToolsProvider,
} from "./environment/tools/host-tools.js";
export type { BuiltinTool, ToolExecutionContext, ToolResult } from "./environment/tools/types.js";
export * from "./trace/index.js";
export * from "./hooks/index.js";

// The plugin library: Node-only readers over a package's npm fields and generated table. The
// vocabulary a plugin compiles against is the `./plugin` subpath's (types only).
export type {
  HookCommand,
  HookPackageContribution,
  McpServerContribution,
  PluginCard,
  PluginSetupKey,
  QuickStart,
  SkillContribution,
  UserPromptTrigger,
  WorkbenchContribution,
} from "./plugin/library.js";
export {
  PLUGIN_NAME_PATTERN,
  PLUGIN_VERSION_PATTERN,
  PluginManifestError,
  parsePackageJson,
  readPackageJson,
  unscopedPackageName,
} from "./plugin/package-json.js";
export type { NpmPackage } from "./plugin/package-json.js";
export { IFACES_FILE, packageEntry, readPluginTable } from "./plugin/table.js";
export type { PluginDeclaration, PluginTable } from "./plugin/table.js";
export { LIBRARY_SLOTS, libraryContributions, slotEntries } from "./plugin/contributions.js";
export type {
  LibraryContributions,
  LibraryHooksContribution,
  PluginMcpServer,
} from "./plugin/contributions.js";
export { hasLibraryContributions, isLibraryPackage, libraryParts } from "./plugin/kinds.js";
export type { LibraryParts } from "./plugin/kinds.js";
export {
  iconImage,
  readInstalledIcon,
  readPluginColorIcon,
  readPluginIcon,
} from "./plugin/icon.js";
export type { IconImage } from "./plugin/icon.js";
export {
  ICON_CONTENT_TYPES,
  ICON_FILE_NAMES,
  MAX_ICON_BYTES,
  iconFileName,
  isIconFileName,
  sniffIconFormat,
} from "./plugin/icon-format.js";
export type { IconFormat } from "./plugin/icon-format.js";
export { isSafeIconSvg, isTintableSvg } from "./plugin/icon-svg.js";
export {
  USER_PROMPT_EVERY_PROMPT_SINCE,
  comparePluginVersions,
  parsePluginVersion,
  pluginContentVersion,
  predatesEveryPromptHooks,
  userPromptTrigger,
} from "./plugin/versions.js";
export { parseSkillFrontmatter } from "./plugin/skill-frontmatter.js";
export type { SkillMetadata } from "./plugin/skill-frontmatter.js";
export {
  useBuiltinPluginPrefixes,
  useInstalledPluginPrefix,
  useLibraryHost,
  usePushedPluginLibrary,
  workspacePluginRoot,
} from "./plugin/library-host.js";
export {
  libraryPlugin,
  libraryPluginPackage,
  libraryPluginReadme,
  librarySkill,
  loadDefaultInstallPlugins,
  loadLibraryPlugins,
  loadPreinstalledPlugins,
  readLibraryPackage,
  readPackageCard,
  usePreinstallExclusions,
} from "./plugin/library-reader.js";
export type {
  HookManifest,
  LibraryHooks,
  LibraryPlugin,
  LibrarySkill,
  LibraryWorkbench,
} from "./plugin/library-reader.js";
export { PLUGIN_CATEGORIES, groupPlugins, loadPluginGroups } from "./plugin/categories.js";
export type { PluginCategory, ResolvedPluginGroup } from "./plugin/categories.js";

// Runtime entry points
export { ContextEngine, reconnectDelayMs } from "./engine/context-engine.js";
export type {
  CompactAvailability,
  CompactionSettings,
  CompactionToolGate,
  CompactionToolVerdict,
  ContextEngineDeps,
  EngineInitialState,
  OpenContextOptions,
  OpenedContext,
  RunOptions,
  TraceSink,
} from "./engine/context-engine.js";
export { ModelSwitchRefusedError, Session } from "./session.js";
export type {
  ModelSwitchOptions,
  ModelSwitchRefusal,
  ModelSwitchSupport,
  SessionConfig,
  SessionOpenContextOptions,
  SessionOpenedContext,
} from "./session.js";
export type { AgentAssembly, ModelRequestContext, PromptSection } from "./agent.js";
// Session-title generation lives in internal/ (an assembly detail of Session.generateTitle);
// only its narrow public surface is re-exported: the result type (part of
// Session.generateTitle's signature) and the two cleaners, sanitizeTitle and truncateTitle,
// which a host also runs over the fallback title it derives from the user's first line — one
// implementation, so a title is cut the same way whichever path produced it. The
// prompt/request internals (buildTitlePrompt / generateTitleWithLLM) are deliberately not
// public; marker stripping (stripConversationMarkers) is exported from the markers module
// through the root's `export *` of `@prismshadow/amsp/markers`.
export { sanitizeTitle, truncateTitle } from "./internal/session-title.js";
export type { SessionTitleResult } from "./internal/session-title.js";
// Session assembly likewise stays internal; only the attachment-line placement rule is
// re-exported, because the server appends `[attached file: …]` lines for the composer's
// uploads and both producers must place them identically (see the markers module).
export { appendAttachmentLines } from "./internal/session-support.js";
// The generated ids: a Session's, and a Workbench page's — the same shape, a different prefix, one
// clock (`formatPageId`). The server mints a page id when it first reads a workbench folder and
// records it as the `source` of every Session that page opens, so the two must never drift.
export { formatPageId, formatSessionId } from "./internal/session-support.js";
// Model-visible path spelling (forward slashes on Windows); the server uses it for its
// [attached file: ...] lines so every path the model reads has one spelling per platform.
export { modelVisiblePath } from "./internal/model-visible-path.js";
// Atomic file replacement: the writer behind every Harness state file, shared with the server so
// both sides of the same file (core's saveProjectConfig, the server's writeRaw) replace it the
// same way.
export { atomicWriteFile, atomicWriteStream } from "./internal/atomic-write.js";
export type {
  AtomicStreamOptions,
  AtomicStreamWriter,
  AtomicWriteOptions,
} from "./internal/atomic-write.js";
// `metaMaxTokens` is the output cap every out-of-band meta request shares — a small budget,
// tightened by the entry's pinned per-model cap. Exported so a host running its own one-off
// requests on a Project's model sizes them the way the SDK sizes its own.
export { Agent, createAgent, metaMaxTokens } from "./agent.js";
export type {
  ControlEnvContext,
  CreateAgentOptions,
  CreateSessionOptions,
  ResumeSessionOptions,
} from "./agent.js";

/** SDK version number. */
export const VERSION = "0.2.23";
/** Release build date (UTC yyyy-mm-dd), stamped by the release workflow next to VERSION; null in a dev/source build. */
export const BUILD_DATE: string | null = null;
/** Full commit sha the release was built from, stamped by the release workflow next to VERSION; null in a dev/source build. */
export const BUILD_COMMIT: string | null = null;

/**
 * Identity of the running build — the sole producer behind `penguin version [--json]` and
 * GET /api/version. The three stamped constants above are the only inputs the release
 * workflow rewrites, so they are declared here and passed in rather than imported by
 * build-info.ts, which would make this barrel and that module a cycle.
 */
export function buildInfo(): BuildInfo {
  return resolveBuildInfo({ version: VERSION, buildDate: BUILD_DATE, commit: BUILD_COMMIT });
}
/**
 * How PenguinHarness names itself on the wire: `penguinharness/<VERSION>`, a product token in
 * the standard `product/version` form, carrying the release-stamped version above. Every HTTP
 * request the harness builds sends it as its User-Agent, and this is the one place the string
 * is spelled. A function rather than a const because core's own callers import this barrel
 * circularly: a call reads VERSION after every module has evaluated.
 */
export function userAgent(): string {
  return `penguinharness/${VERSION}`;
}
// Version-string helpers (shared by the CLI's `penguin update` and the server's update check).
export { compareVersions, normalizeVersion } from "./internal/version.js";
export {
  formatCompatibility,
  isCompatibleWithPenguin,
  isValidCompatibilityRange,
  parsePenguinCompatibility,
} from "./plugin/compatibility.js";
export type { PenguinCompatibility } from "./plugin/compatibility.js";

// PRFC-0027 plugin feature expressions, built-in classifiers, and table parser.
export type { FeatureEvalEnv, FeatureExpr } from "./plugin/feature-expr.js";
export {
  collectFeatureExprRefs,
  evaluateFeatureExpr,
  FEATURE_EXPR_MAX_DEPTH,
  FEATURE_EXPR_MAX_LENGTH,
  FEATURE_EXPR_MAX_NODES,
  FeatureExprError,
  formatFeatureExpr,
  IDENT_PATTERN,
  NS_PATTERN,
  parseFeatureExpr,
  RESERVED_WORDS,
  VALUE_PATTERN,
} from "./plugin/feature-expr.js";
export type {
  HostEnvironment,
  PartitionFeature,
  PartitionFeatureMeta,
  PartitionProbeCtx,
} from "./plugin/features.js";
export type {
  PluginDepItem,
  PluginDepsContribution,
  PluginFeatureContribution,
} from "./plugin/library.js";
export {
  ArchFeature,
  createBuiltinPartitionEvaluator,
  currentHostEnvironment,
  currentHostTargetTriple,
  isValidTargetValue,
  LibcFeature,
  normalizeTargetValue,
  OsFeature,
  TARGET_ALIASES,
  TARGET_TRIPLE_PATTERN,
  TargetFeature,
} from "./plugin/features.js";
export type {
  DepVersionOp,
  ParsedDepVersionConstraint,
  PluginTableDep,
  PluginTableFeature,
} from "./plugin/table.js";
export {
  isValidDepPackageName,
  isValidDepPackageSpecifier,
  isValidDepVersionConstraint,
  isValidFeatureIdent,
  parseDepVersionConstraint,
  parsePluginTable as parsePluginIfaceTable,
} from "./plugin/table.js";
