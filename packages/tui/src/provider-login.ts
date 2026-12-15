/**
 * Pi-style provider account sign-in flow for the full-screen TUI (`runProviderLogin`).
 *
 * Drives PenguinHarness's real first-party provider authorization routes — never storing
 * or handling provider secrets on the CLI side:
 * - `model-oauth` (`POST /api/projects/:p/model-oauth/start`, `GET …/:flowId`, `POST …/:flowId/code`)
 * - `platform-auth` (`POST /api/projects/:p/platform-auth/start`, `GET …/:flowId/status`, `POST …/:flowId/retry|cancel`)
 * - `modelscope-auth` (`POST /api/projects/:p/modelscope-auth/start`, `GET …/:flowId/status`, `POST …/:flowId/retry|cancel`)
 *
 * Every flow start, browser launch, manual code submission, and Project default-model write
 * runs only on explicit user action. The authorization URL stays visible in the modal for manual
 * browser sign-in, and local browser opening reuses `browserCommand` only when safe and applicable.
 */
import { spawn } from "node:child_process";
import type {
  DefaultModelOffer,
  DefaultModelResponse,
  ModelOAuthCodeResponse,
  ModelOAuthErrorCode,
  ModelOAuthMode,
  ModelOAuthStartResponse,
  ModelOAuthStatusResponse,
  PlatformAuthFlowErrorCode,
  PlatformAuthFlowStatusResponse,
  PlatformAuthStartResponse,
} from "@prismshadow/penguin-server/api";
import {
  ApiError,
  type ModelRefDto,
  type ModelsResponse,
  type ServerClient,
} from "@prismshadow/penguin-server/cli";
import {
  MODEL_PROVIDERS,
  PENGUIN_GO_BASE_URL,
  type ModelProviderInfo,
} from "@prismshadow/penguin-server/model-catalog";
import { browserCommand } from "@prismshadow/penguin-cli-runtime/browser-command";
import type {
  PenguinTuiScreen,
  PickerItem,
  PromptInputOptions,
  ScreenLocale,
} from "./screen/types.js";

const enc = encodeURIComponent;

const DEFAULT_POLL_INTERVAL_MS = 2_500;
const DEFAULT_MAX_WAIT_MS = 10 * 60 * 1000;
const MAX_AUTHORIZE_URL_LENGTH = 2048;

/** Matches `CODE_RE` in `library/model/src/model-oauth-routes.ts`. */
const AUTH_CODE_RE = /^[A-Za-z0-9._~-]{1,512}$/;

/** Characters interpreted by Windows `cmd.exe /c start`; refuse shell-unsafe URLs on win32. */
const WIN_CMD_META_RE = /[&|<>^%"'!;()`]/;

/** Control characters and whitespace that must never appear in an authorization URL. */
const UNSAFE_URL_CHAR_RE = /[\u0000-\u0020\u007f]/;

const FLOW_NOT_FOUND_CODES: ReadonlySet<string> = new Set([
  "model_oauth_flow_not_found",
  "platform_auth_flow_not_found",
  "modelscope_auth_flow_not_found",
]);

/** First-party server authorization route families backed by the built-in model catalog. */
export type ProviderLoginKind = "model-oauth" | "platform-auth" | "modelscope-auth";
type BridgeLoginKind = "platform-auth" | "modelscope-auth";

/** Catalog-derived provider entry offering first-party account sign-in. */
export interface SupportedLoginProvider {
  readonly id: string;
  readonly label: string;
  readonly kind: ProviderLoginKind;
  readonly endpoint: string;
  readonly connectDefault?: string;
}

/** Model returned to the caller when sign-in succeeds and the user elects to use a model. */
export interface ProviderLoginResult {
  readonly provider: string;
  readonly modelId: string;
}

/** Parameters for `runProviderLogin`. */
export interface ProviderLoginOptions {
  readonly screen: PenguinTuiScreen;
  readonly client: ServerClient;
  readonly projectId: string;
  readonly locale: ScreenLocale;
  readonly isCurrent: () => boolean;
  /** Optional runtime seam for deterministic browser-open tests without spawning processes. */
  readonly openBrowser?: (url: string) => boolean | Promise<boolean>;
  /** Override background poll interval in ms (defaults to 2500 ms). */
  readonly pollIntervalMs?: number;
  /** Override maximum background poll duration in ms (defaults to 10 minutes). */
  readonly maxWaitMs?: number;
  /** Override platform for browser-open applicability checks (defaults to `process.platform`). */
  readonly platform?: NodeJS.Platform;
  /** Override environment for browser-open applicability checks (defaults to `process.env`). */
  readonly env?: NodeJS.ProcessEnv;
}

type PromptInputFn = (options: PromptInputOptions) => Promise<string | null>;

interface ActiveFlow {
  readonly provider: SupportedLoginProvider;
  readonly flowId: string;
  readonly authorizeUrl: string;
  readonly mode: "callback" | "manual" | "bridge";
  readonly redirectDowngraded: boolean;
  readonly deadlineMs: number;
}

interface LoginSuccess {
  readonly applied?: number;
  readonly defaultOffer?: DefaultModelOffer;
}

type PollOutcome =
  | { readonly kind: "pending"; readonly applying: boolean }
  | { readonly kind: "done"; readonly success: LoginSuccess }
  | {
      readonly kind: "failed";
      readonly message: string;
      readonly retryableApply: boolean;
      readonly flowExpired: boolean;
    };

type ReviewAction = "start-callback" | "start-manual" | "start-bridge" | "back" | "cancel";
type FlowAction =
  "open-browser" | "check-status" | "enter-code" | "switch-manual" | "view-url" | "cancel";
type FailureAction = "retry-apply" | "start-again" | "choose-provider" | "cancel";
type FinishAction = "set-default" | "use-session" | "pick-model" | "done";

interface LoginCopy {
  readonly providerPickerTitle: string;
  readonly providerPickerSubtitle: (projectId: string, serverLabel: string) => string;
  readonly methodLabel: (kind: ProviderLoginKind) => string;
  readonly providerDetail: (kind: ProviderLoginKind, endpoint: string, projectId: string) => string;
  readonly reviewTitle: (providerLabel: string) => string;
  readonly reviewSubtitle: (endpoint: string, projectId: string) => string;
  readonly startCallbackLabel: string;
  readonly startCallbackDesc: string;
  readonly startManualLabel: string;
  readonly startManualDesc: string;
  readonly startBridgeLabel: string;
  readonly startBridgeDesc: string;
  readonly backLabel: string;
  readonly cancelLabel: string;
  readonly flowTitle: (providerLabel: string, host: string) => string;
  readonly openBrowserLabel: string;
  readonly openBrowserAgainLabel: string;
  readonly openBrowserDesc: (host: string) => string;
  readonly checkStatusLabel: string;
  readonly checkStatusWaitingDesc: string;
  readonly checkStatusApplyingDesc: string;
  readonly enterCodeLabel: string;
  readonly enterCodeDesc: string;
  readonly switchManualLabel: string;
  readonly switchManualDesc: string;
  readonly viewUrlLabel: string;
  readonly viewUrlDesc: string;
  readonly viewUrlTitle: (providerLabel: string) => string;
  readonly viewUrlSubtitle: (host: string, projectId: string) => string;
  readonly codePromptTitle: (providerLabel: string) => string;
  readonly codePromptPlaceholder: string;
  readonly statusBrowserOpened: string;
  readonly statusBrowserFailed: string;
  readonly statusRedirectDowngraded: string;
  readonly statusStillPending: string;
  readonly statusApplying: string;
  readonly statusInvalidCodeFormat: string;
  readonly statusPromptUnavailable: string;
  readonly failureTitle: (providerLabel: string) => string;
  readonly retryApplyLabel: string;
  readonly retryApplyDesc: string;
  readonly startAgainLabel: string;
  readonly chooseProviderLabel: string;
  readonly closeLabel: string;
  readonly finishTitle: (providerLabel: string) => string;
  readonly finishSubtitle: (applied: number | undefined, currentDefault?: string) => string;
  readonly setDefaultLabel: (modelLabel: string) => string;
  readonly setDefaultDesc: (projectId: string) => string;
  readonly useSessionLabel: (modelLabel: string, keepDefault: boolean) => string;
  readonly useSessionDesc: string;
  readonly pickModelLabel: (providerLabel: string) => string;
  readonly pickModelTitle: (providerLabel: string) => string;
  readonly pickModelSubtitle: (projectId: string) => string;
  readonly doneKeepLabel: string;
  readonly doneLabel: string;
  readonly defaultWriteUnsupported: string;
  readonly defaultWriteFailed: (detail: string) => string;
  readonly errors: {
    readonly unsupportedServer: (providerLabel: string) => string;
    readonly unauthorized: string;
    readonly forbiddenOwner: string;
    readonly rateLimited: string;
    readonly invalidAuthorizeUrl: string;
    readonly expired: string;
    readonly cancelledByUser: string;
    readonly networkFailed: (detail: string) => string;
    readonly oauth: Record<ModelOAuthErrorCode, string>;
    readonly bridge: Record<PlatformAuthFlowErrorCode, string>;
    readonly modelScopeBridge: Record<PlatformAuthFlowErrorCode, string>;
  };
}

const EN_COPY: LoginCopy = {
  providerPickerTitle: "Sign in with provider account",
  providerPickerSubtitle: (projectId, serverLabel) =>
    `Project ${projectId} on ${serverLabel} (stores a group key on the server)`,
  methodLabel: (kind) => (kind === "model-oauth" ? "OAuth PKCE" : "Browser key authorization"),
  providerDetail: (kind, endpoint, projectId) =>
    kind === "model-oauth"
      ? `Endpoint: ${endpoint}  Scope: Project ${projectId} group API key (OAuth PKCE)`
      : kind === "platform-auth"
        ? `Endpoint: ${endpoint}  Scope: Project ${projectId} group API key and catalog sync`
        : `Endpoint: ${endpoint}  Scope: Project ${projectId} group API token (server refresh)`,
  reviewTitle: (label) => `Sign in to ${label}`,
  reviewSubtitle: (endpoint, projectId) =>
    `Endpoint: ${endpoint}  Scope: Project ${projectId} group key`,
  startCallbackLabel: "Start browser sign-in (automatic redirect)",
  startCallbackDesc: "Opens a server flow; redirect finishes sign-in automatically",
  startManualLabel: "Start browser sign-in (manual code)",
  startManualDesc: "Use over SSH or when the browser cannot reach this server",
  startBridgeLabel: "Start browser sign-in",
  startBridgeDesc: "Creates a one-time authorization link on this server",
  backLabel: "Choose another provider",
  cancelLabel: "Cancel",
  flowTitle: (label, host) => `Sign in to ${label} (${host})`,
  openBrowserLabel: "Open authorization URL in browser",
  openBrowserAgainLabel: "Open authorization URL in browser again",
  openBrowserDesc: (host) => `Opens ${host} in your local browser`,
  checkStatusLabel: "Check authorization status now",
  checkStatusWaitingDesc: "Waiting for browser sign-in to complete",
  checkStatusApplyingDesc: "Saving authorized key to Project config",
  enterCodeLabel: "Enter authorization code",
  enterCodeDesc: "Paste the one-time code shown after signing in",
  switchManualLabel: "Use manual authorization code instead",
  switchManualDesc: "Start a manual-code flow if redirect cannot reach this server",
  viewUrlLabel: "View full authorization URL",
  viewUrlDesc: "Inspect or copy the full URL for manual browser sign-in",
  viewUrlTitle: (label) => `${label} authorization URL`,
  viewUrlSubtitle: (host, projectId) =>
    `Copy this URL into your browser (${host}, Project ${projectId}); press Esc to return`,
  codePromptTitle: (label) => `${label} authorization code`,
  codePromptPlaceholder: "Paste one-time authorization code",
  statusBrowserOpened: "Browser opened. Complete sign-in there, or open the URL above manually.",
  statusBrowserFailed: "Could not open browser automatically. Open the URL above manually.",
  statusRedirectDowngraded: "Server requires manual code mode for this origin.",
  statusStillPending: "Still waiting for browser sign-in to finish.",
  statusApplying: "Authorization received. Saving group key on the server.",
  statusInvalidCodeFormat: "That does not look like a valid authorization code. Try again.",
  statusPromptUnavailable: "This terminal screen cannot open a text prompt for manual code entry.",
  failureTitle: (label) => `${label} sign-in did not complete`,
  retryApplyLabel: "Retry saving key",
  retryApplyDesc: "Save the already-authorized key without signing in again",
  startAgainLabel: "Start again",
  chooseProviderLabel: "Choose another provider",
  closeLabel: "Close",
  finishTitle: (label) => `${label} connected`,
  finishSubtitle: (applied, currentDefault) => {
    const countText =
      applied !== undefined
        ? `Group key saved (${applied} ${applied === 1 ? "model" : "models"}).`
        : "Group key saved on the server.";
    return currentDefault ? `${countText} Current default: ${currentDefault}` : countText;
  },
  setDefaultLabel: (model) => `Set ${model} as Project default`,
  setDefaultDesc: (projectId) => `Updates default model for Project ${projectId} and uses it now`,
  useSessionLabel: (model, keepDefault) =>
    keepDefault ? `Use ${model} in this Session only` : `Use ${model}`,
  useSessionDesc: "Keeps the existing Project default model unchanged",
  pickModelLabel: (label) => `Choose another ${label} model`,
  pickModelTitle: (label) => `Select ${label} model`,
  pickModelSubtitle: (projectId) => `Configured models for Project ${projectId}`,
  doneKeepLabel: "Done (keep current model)",
  doneLabel: "Done",
  defaultWriteUnsupported:
    "This server does not support updating the Project default model via API. Key is saved.",
  defaultWriteFailed: (detail) => `Could not update Project default model: ${detail}`,
  errors: {
    unsupportedServer: (label) =>
      `This server does not support account sign-in for ${label}. Upgrade the server or sign in with an API key.`,
    unauthorized: "Server authentication failed. Sign in to the server first.",
    forbiddenOwner: "Only the Project owner can authorize provider keys.",
    rateLimited: "Too many authorization requests right now. Wait a moment and try again.",
    invalidAuthorizeUrl: "Server returned an invalid authorization URL.",
    expired: "Authorization expired before completing. Start again.",
    cancelledByUser: "Authorization was cancelled.",
    networkFailed: (detail) => `Authorization request failed: ${detail}`,
    oauth: {
      invalid_request: "The authorization request was rejected. Start again.",
      code_rejected: "That authorization code expired or was already used. Start again.",
      upstream_failed: "The provider returned no usable key. Start again.",
      unreachable: "The provider could not be reached. Check the network and start again.",
      apply_failed:
        "A key was created but could not be saved. Authorize again and delete the unused key in the provider console.",
    },
    bridge: {
      unreachable: "Penguin Go could not be reached. Check the network and start again.",
      upstream_failed: "Penguin Go could not complete authorization. Start again.",
      invalid_key: "Penguin Go returned no usable API key. Start again.",
      expired: "The authorization expired. Start again.",
      locked: "The authorization was locked. Start again.",
      already_delivered: "That authorization was already delivered. Start again.",
      apply_failed:
        "The API key was received but could not be saved. Retry saving without signing in again.",
    },
    modelScopeBridge: {
      unreachable:
        "The authorization bridge could not be reached. Check the network and start again.",
      upstream_failed: "The authorization bridge could not complete sign-in. Start again.",
      invalid_key: "The bridge returned no usable API token. Start again.",
      expired: "The authorization expired. Start again.",
      locked: "The authorization was locked. Start again.",
      already_delivered: "That authorization was already delivered. Start again.",
      apply_failed:
        "The API token was received but could not be saved. Retry saving without signing in again.",
    },
  },
};

const ZH_COPY: LoginCopy = {
  providerPickerTitle: "使用供应商账号登录",
  providerPickerSubtitle: (projectId, serverLabel) =>
    `Project ${projectId}（服务端 ${serverLabel}），分组密钥保存在服务端`,
  methodLabel: (kind) => (kind === "model-oauth" ? "OAuth PKCE" : "浏览器密钥授权"),
  providerDetail: (kind, endpoint, projectId) =>
    kind === "model-oauth"
      ? `端点：${endpoint}  范围：为 Project ${projectId} 写入分组 API key（OAuth PKCE）`
      : kind === "platform-auth"
        ? `端点：${endpoint}  范围：为 Project ${projectId} 写入分组 API key 并同步模型目录`
        : `端点：${endpoint}  范围：为 Project ${projectId} 写入分组 API token（服务端续期）`,
  reviewTitle: (label) => `登录 ${label}`,
  reviewSubtitle: (endpoint, projectId) => `端点：${endpoint}  范围：Project ${projectId} 分组密钥`,
  startCallbackLabel: "开始浏览器登录（自动跳转）",
  startCallbackDesc: "在服务端创建授权流程，浏览器跳转后自动完成",
  startManualLabel: "开始浏览器登录（手动填写授权码）",
  startManualDesc: "适用于 SSH 或浏览器无法直连服务端的情况",
  startBridgeLabel: "开始浏览器登录",
  startBridgeDesc: "在服务端创建一次性授权链接",
  backLabel: "选择其他供应商",
  cancelLabel: "取消",
  flowTitle: (label, host) => `登录 ${label}（${host}）`,
  openBrowserLabel: "在浏览器中打开授权链接",
  openBrowserAgainLabel: "重新在浏览器中打开授权链接",
  openBrowserDesc: (host) => `使用本地浏览器打开 ${host}`,
  checkStatusLabel: "立即检查授权状态",
  checkStatusWaitingDesc: "等待在浏览器中完成授权",
  checkStatusApplyingDesc: "正在将授权密钥写入 Project 配置",
  enterCodeLabel: "输入授权码",
  enterCodeDesc: "粘贴登录后页面显示的一次性授权码",
  switchManualLabel: "改为手动填写授权码",
  switchManualDesc: "如果浏览器无法跳回服务端，可切换为手动授权码模式",
  viewUrlLabel: "查看完整授权链接",
  viewUrlDesc: "查看或复制完整链接以便手动在浏览器打开",
  viewUrlTitle: (label) => `${label} 授权链接`,
  viewUrlSubtitle: (host, projectId) =>
    `请复制此链接到浏览器打开（${host}，Project ${projectId}），按 Esc 返回`,
  codePromptTitle: (label) => `输入 ${label} 授权码`,
  codePromptPlaceholder: "粘贴一次性授权码",
  statusBrowserOpened: "已尝试打开浏览器。请在浏览器中完成授权，或手动打开上方链接。",
  statusBrowserFailed: "无法自动打开浏览器，请手动打开上方链接。",
  statusRedirectDowngraded: "当前服务端地址仅支持手动授权码模式。",
  statusStillPending: "仍在等待浏览器完成授权。",
  statusApplying: "已收到授权结果，正在服务端保存分组密钥。",
  statusInvalidCodeFormat: "授权码格式无效，请重新粘贴。",
  statusPromptUnavailable: "当前终端界面不支持输入弹窗，无法手动输入授权码。",
  failureTitle: (label) => `${label} 登录未完成`,
  retryApplyLabel: "重试保存密钥",
  retryApplyDesc: "直接重试写入已取得的密钥，无需再次登录",
  startAgainLabel: "重新开始",
  chooseProviderLabel: "选择其他供应商",
  closeLabel: "关闭",
  finishTitle: (label) => `已连接 ${label}`,
  finishSubtitle: (applied, currentDefault) => {
    const countText =
      applied !== undefined
        ? `已保存分组密钥（${applied} 个模型使用）。`
        : "已在服务端保存分组密钥。";
    return currentDefault ? `${countText} 当前默认模型：${currentDefault}` : countText;
  },
  setDefaultLabel: (model) => `将 ${model} 设为 Project 默认模型`,
  setDefaultDesc: (projectId) => `更新 Project ${projectId} 的默认模型并立即使用`,
  useSessionLabel: (model, keepDefault) =>
    keepDefault ? `仅在当前 Session 使用 ${model}` : `使用 ${model}`,
  useSessionDesc: "保持当前 Project 默认模型不变",
  pickModelLabel: (label) => `选择其他 ${label} 模型`,
  pickModelTitle: (label) => `选择 ${label} 模型`,
  pickModelSubtitle: (projectId) => `Project ${projectId} 中已配置的模型`,
  doneKeepLabel: "完成（保持当前模型）",
  doneLabel: "完成",
  defaultWriteUnsupported: "当前服务端不支持通过接口修改 Project 默认模型，分组密钥已保存。",
  defaultWriteFailed: (detail) => `未能更新 Project 默认模型：${detail}`,
  errors: {
    unsupportedServer: (label) =>
      `当前服务端不支持 ${label} 账号登录，请升级服务端或改用 API key 登录。`,
    unauthorized: "服务端认证失败，请先登录服务端。",
    forbiddenOwner: "只有 Project 所有者可以授权供应商密钥。",
    rateLimited: "授权请求过于频繁，请稍后重试。",
    invalidAuthorizeUrl: "服务端返回的授权链接无效。",
    expired: "授权已过期，请重新开始。",
    cancelledByUser: "授权已取消。",
    networkFailed: (detail) => `授权请求失败：${detail}`,
    oauth: {
      invalid_request: "授权请求被拒绝，请重新开始。",
      code_rejected: "该授权码已过期或已被使用，请重新开始。",
      upstream_failed: "供应商未返回可用的 API key，请重新开始。",
      unreachable: "无法连接供应商，请检查网络后重新开始。",
      apply_failed: "API key 已创建但未能保存，请重新授权并在供应商控制台删除未使用的 key。",
    },
    bridge: {
      unreachable: "无法连接 Penguin Go，请检查网络后重新开始。",
      upstream_failed: "Penguin Go 未能完成授权，请重新开始。",
      invalid_key: "Penguin Go 未返回可用的 API key，请重新开始。",
      expired: "授权已过期，请重新开始。",
      locked: "授权已锁定，请重新开始。",
      already_delivered: "该授权结果已交付，请重新开始。",
      apply_failed: "API key 已取得但未能保存，可直接重试保存，无需再次登录。",
    },
    modelScopeBridge: {
      unreachable: "无法连接授权中转服务，请检查网络后重新开始。",
      upstream_failed: "授权中转服务未能完成登录，请重新开始。",
      invalid_key: "授权中转服务未返回可用的 API token，请重新开始。",
      expired: "授权已过期，请重新开始。",
      locked: "授权已锁定，请重新开始。",
      already_delivered: "该授权结果已交付，请重新开始。",
      apply_failed: "API token 已取得但未能保存，可直接重试保存，无需再次登录。",
    },
  },
};

function getLoginCopy(locale: ScreenLocale): LoginCopy {
  return locale === "zh" ? ZH_COPY : EN_COPY;
}

/** Derives supported first-party account sign-in providers directly from the built-in catalog. */
export function getSupportedLoginProviders(
  providers: readonly ModelProviderInfo[] = MODEL_PROVIDERS,
): SupportedLoginProvider[] {
  const supported: SupportedLoginProvider[] = [];
  for (const provider of providers) {
    const base = {
      id: provider.id,
      label: provider.label,
      ...(provider.connectDefault !== undefined ? { connectDefault: provider.connectDefault } : {}),
    };
    if (provider.oauth !== undefined) {
      supported.push({ ...base, kind: "model-oauth", endpoint: provider.oauth.authorizeUrl });
    } else if (provider.bridgeAuth?.flow === "penguin-go") {
      supported.push({
        ...base,
        kind: "platform-auth",
        endpoint: provider.apiKeyUrl ?? PENGUIN_GO_BASE_URL,
      });
    } else if (provider.bridgeAuth?.flow === "modelscope") {
      supported.push({
        ...base,
        kind: "modelscope-auth",
        endpoint: provider.gatewayBaseUrl ?? provider.apiKeyUrl ?? "https://www.modelscope.cn",
      });
    }
  }
  return supported;
}

/** Validates an external authorization URL before displaying or opening it. */
export function validateAuthorizeUrl(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_AUTHORIZE_URL_LENGTH ||
    UNSAFE_URL_CHAR_RE.test(value)
  ) {
    return null;
  }
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.username !== "" ||
      parsed.password !== ""
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/**
 * Resolves the safe local browser command using `serve.ts`'s `browserCommand` helper, or returns
 * `null` when automatic browser launch is unsafe or not applicable (headless Linux, SSH session,
 * or Windows `cmd /c start` with shell metacharacters such as `&` in query parameters).
 */
export function resolveSafeBrowserCommand(
  url: string,
  platform: string = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): { command: string; args: string[] } | null {
  const valid = validateAuthorizeUrl(url);
  if (valid === null) return null;
  const isSsh = Boolean(env.SSH_CONNECTION || env.SSH_TTY);
  if (platform === "darwin") return isSsh ? null : browserCommand(platform, valid);
  if (platform === "win32") {
    return isSsh || WIN_CMD_META_RE.test(valid) ? null : browserCommand(platform, valid);
  }
  return env.DISPLAY || env.WAYLAND_DISPLAY ? browserCommand(platform, valid) : null;
}

function spawnLocalBrowser(url: string, platform: string, env: NodeJS.ProcessEnv): boolean {
  const cmd = resolveSafeBrowserCommand(url, platform, env);
  if (cmd === null) return false;
  try {
    const child = spawn(cmd.command, cmd.args, { detached: true, stdio: "ignore", shell: false });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function getPromptInput(screen: PenguinTuiScreen): PromptInputFn | null {
  const candidate = (screen as { promptInput?: unknown }).promptInput;
  if (typeof candidate !== "function") return null;
  return (options: PromptInputOptions) => (candidate as PromptInputFn).call(screen, options);
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host || rawUrl;
  } catch {
    return rawUrl;
  }
}

const oauthPrefix = (projectId: string): string => `/api/projects/${enc(projectId)}/model-oauth`;
const bridgePrefix = (kind: BridgeLoginKind, projectId: string): string =>
  `/api/projects/${enc(projectId)}/${kind}`;

function isFlowNotFoundError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404 && FLOW_NOT_FOUND_CODES.has(err.code);
}

function isUnsupportedServerError(err: unknown, stage: "start" | "default"): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 405 || err.status === 501) return true;
  if (err.status === 404) {
    return !FLOW_NOT_FOUND_CODES.has(err.code) && err.code !== "project_not_found";
  }
  if (stage === "start") {
    if (err.code.endsWith("_disabled")) return true;
    if (err.status === 400 && /does not support authorizing/i.test(err.detail || err.message)) {
      return true;
    }
  }
  return false;
}

function describeRequestError(
  err: unknown,
  providerLabel: string,
  copy: LoginCopy,
  stage: "start" | "poll" | "code",
): string {
  if (stage === "start" && isUnsupportedServerError(err, "start")) {
    return copy.errors.unsupportedServer(providerLabel);
  }
  if (err instanceof ApiError) {
    if (err.status === 401) return copy.errors.unauthorized;
    if (err.status === 403) return copy.errors.forbiddenOwner;
    if (err.status === 429) return copy.errors.rateLimited;
    if (isFlowNotFoundError(err)) return copy.errors.expired;
    if (stage === "code" && err.status === 409 && err.code === "model_oauth_flow_used") {
      return copy.errors.oauth.code_rejected;
    }
    return copy.errors.networkFailed(err.detail || err.message);
  }
  return copy.errors.networkFailed(err instanceof Error ? err.message : String(err));
}

function bridgeErrorText(
  kind: BridgeLoginKind,
  code: PlatformAuthFlowErrorCode | undefined,
  copy: LoginCopy,
): string {
  const table = kind === "platform-auth" ? copy.errors.bridge : copy.errors.modelScopeBridge;
  return (code !== undefined ? table[code] : undefined) ?? table.upstream_failed;
}

function oauthErrorText(code: ModelOAuthErrorCode | undefined, copy: LoginCopy): string {
  return (
    (code !== undefined ? copy.errors.oauth[code] : undefined) ?? copy.errors.oauth.upstream_failed
  );
}

function toSuccess(applied?: number, defaultOffer?: DefaultModelOffer): LoginSuccess {
  return {
    ...(applied !== undefined ? { applied } : {}),
    ...(defaultOffer !== undefined ? { defaultOffer } : {}),
  };
}

function mapBridgeStatus(
  kind: BridgeLoginKind,
  res: PlatformAuthFlowStatusResponse,
  copy: LoginCopy,
): PollOutcome {
  if (res.status === "pending" || res.status === "applying") {
    return { kind: "pending", applying: res.status === "applying" };
  }
  if (res.status === "completed") {
    return { kind: "done", success: toSuccess(res.applied, res.defaultOffer) };
  }
  if (res.status === "apply_failed") {
    return {
      kind: "failed",
      message: bridgeErrorText(kind, res.error ?? "apply_failed", copy),
      retryableApply: true,
      flowExpired: false,
    };
  }
  if (res.status === "cancelled") {
    return {
      kind: "failed",
      message: copy.errors.cancelledByUser,
      retryableApply: false,
      flowExpired: false,
    };
  }
  return {
    kind: "failed",
    message: bridgeErrorText(kind, res.error, copy),
    retryableApply: false,
    flowExpired: res.error === "expired",
  };
}

async function startProviderFlow(
  client: ServerClient,
  projectId: string,
  provider: SupportedLoginProvider,
  requestedOAuthMode: ModelOAuthMode,
  maxWaitMs: number,
  copy: LoginCopy,
): Promise<
  | { readonly ok: true; readonly flow: ActiveFlow }
  | { readonly ok: false; readonly message: string }
> {
  const now = Date.now();
  try {
    if (provider.kind === "model-oauth") {
      const res = await client.request<ModelOAuthStartResponse>(
        "POST",
        `${oauthPrefix(projectId)}/start`,
        { provider: provider.id, mode: requestedOAuthMode },
      );
      const authorizeUrl = validateAuthorizeUrl(res?.authorizeUrl);
      if (!res?.flowId || authorizeUrl === null) {
        return { ok: false, message: copy.errors.invalidAuthorizeUrl };
      }
      const mode: "callback" | "manual" = res.mode === "manual" ? "manual" : "callback";
      return {
        ok: true,
        flow: {
          provider,
          flowId: res.flowId,
          authorizeUrl,
          mode,
          redirectDowngraded: requestedOAuthMode === "callback" && mode === "manual",
          deadlineMs: now + maxWaitMs,
        },
      };
    }

    const res = await client.request<PlatformAuthStartResponse>(
      "POST",
      `${bridgePrefix(provider.kind, projectId)}/start`,
      {},
    );
    const authorizeUrl = validateAuthorizeUrl(res?.authorizeUrl);
    if (!res?.flowId || authorizeUrl === null) {
      if (res?.flowId) {
        await cancelBridgeFlow(client, projectId, provider.kind, res.flowId);
      }
      return { ok: false, message: copy.errors.invalidAuthorizeUrl };
    }
    const serverExpiry = typeof res.expiresAt === "string" ? Date.parse(res.expiresAt) : NaN;
    const deadlineMs =
      Number.isFinite(serverExpiry) && serverExpiry > now
        ? Math.min(serverExpiry, now + maxWaitMs)
        : now + maxWaitMs;
    return {
      ok: true,
      flow: {
        provider,
        flowId: res.flowId,
        authorizeUrl,
        mode: "bridge",
        redirectDowngraded: false,
        deadlineMs,
      },
    };
  } catch (err) {
    return { ok: false, message: describeRequestError(err, provider.label, copy, "start") };
  }
}

async function pollProviderFlow(
  client: ServerClient,
  projectId: string,
  flow: ActiveFlow,
  copy: LoginCopy,
): Promise<PollOutcome> {
  try {
    if (flow.provider.kind === "model-oauth") {
      const res = await client.request<ModelOAuthStatusResponse>(
        "GET",
        `${oauthPrefix(projectId)}/${enc(flow.flowId)}`,
      );
      if (res.status === "pending") return { kind: "pending", applying: false };
      if (res.status === "done") {
        return { kind: "done", success: toSuccess(res.applied, res.defaultOffer) };
      }
      return {
        kind: "failed",
        message: oauthErrorText(res.error, copy),
        retryableApply: false,
        flowExpired: false,
      };
    }
    const res = await client.request<PlatformAuthFlowStatusResponse>(
      "GET",
      `${bridgePrefix(flow.provider.kind, projectId)}/${enc(flow.flowId)}/status`,
    );
    return mapBridgeStatus(flow.provider.kind, res, copy);
  } catch (err) {
    return {
      kind: "failed",
      message: describeRequestError(err, flow.provider.label, copy, "poll"),
      retryableApply: false,
      flowExpired: isFlowNotFoundError(err),
    };
  }
}

async function retryBridgeApply(
  client: ServerClient,
  projectId: string,
  kind: BridgeLoginKind,
  flowId: string,
  providerLabel: string,
  copy: LoginCopy,
): Promise<PollOutcome> {
  try {
    const res = await client.request<PlatformAuthFlowStatusResponse>(
      "POST",
      `${bridgePrefix(kind, projectId)}/${enc(flowId)}/retry`,
      {},
    );
    return mapBridgeStatus(kind, res, copy);
  } catch (err) {
    const expired = isFlowNotFoundError(err);
    return {
      kind: "failed",
      message: describeRequestError(err, providerLabel, copy, "poll"),
      retryableApply: !expired,
      flowExpired: expired,
    };
  }
}

async function cancelBridgeFlow(
  client: ServerClient,
  projectId: string,
  kind: ProviderLoginKind,
  flowId: string,
): Promise<void> {
  if (kind === "model-oauth") return;
  try {
    await client.request<{ ok?: boolean }>(
      "POST",
      `${bridgePrefix(kind, projectId)}/${enc(flowId)}/cancel`,
      {},
    );
  } catch {
    // Best-effort server cleanup; never blocks user cancellation.
  }
}

async function fetchProjectModels(
  client: ServerClient,
  projectId: string,
): Promise<ModelsResponse | undefined> {
  try {
    return await client.request<ModelsResponse>("GET", `/api/projects/${enc(projectId)}/models`);
  } catch {
    return undefined;
  }
}

function modelDisplayLabel(ref: ModelRefDto, models: ModelsResponse | undefined): string {
  const row = models?.models.find(
    (item) => item.provider === ref.provider && item.modelId === ref.modelId,
  );
  const name = row?.displayName?.trim();
  return name && name !== ref.modelId ? `${name} (${ref.modelId})` : ref.modelId;
}

function sameModelRef(a: ModelRefDto | undefined, b: ModelRefDto | undefined): boolean {
  return a !== undefined && b !== undefined && a.provider === b.provider && a.modelId === b.modelId;
}

async function waitForFlowAction(
  opts: ProviderLoginOptions,
  flow: ActiveFlow,
  items: readonly PickerItem<FlowAction>[],
  initialSelectedId: string,
  copy: LoginCopy,
  allowPoll: boolean,
): Promise<
  | { readonly source: "user"; readonly choice: FlowAction | null }
  | { readonly source: "poll"; readonly outcome: PollOutcome }
> {
  const pickerPromise = opts.screen.openPicker<FlowAction>({
    title: copy.flowTitle(flow.provider.label, hostOf(flow.authorizeUrl)),
    subtitle: flow.authorizeUrl,
    items,
    initialSelectedId,
    searchable: false,
  });

  if (!allowPoll) {
    return { source: "user", choice: (await pickerPromise)?.value ?? null };
  }

  const pollIntervalMs = Math.max(50, opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);
  let stopped = false;
  let bgOutcome: PollOutcome | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const scheduleNext = (): void => {
    if (stopped || !opts.isCurrent()) return;
    timer = setTimeout(() => {
      timer = null;
      void tick();
    }, pollIntervalMs);
  };

  const tick = async (): Promise<void> => {
    if (stopped || !opts.isCurrent()) return;
    if (Date.now() >= flow.deadlineMs) {
      bgOutcome = {
        kind: "failed",
        message: copy.errors.expired,
        retryableApply: false,
        flowExpired: true,
      };
      stopped = true;
      opts.screen.closeOverlay();
      return;
    }
    const outcome = await pollProviderFlow(opts.client, opts.projectId, flow, copy);
    if (stopped || !opts.isCurrent()) return;
    if (outcome.kind === "pending") {
      scheduleNext();
      return;
    }
    bgOutcome = outcome;
    stopped = true;
    opts.screen.closeOverlay();
  };

  scheduleNext();

  try {
    const picked = await pickerPromise;
    return bgOutcome !== null
      ? { source: "poll", outcome: bgOutcome }
      : { source: "user", choice: picked?.value ?? null };
  } finally {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
  }
}

async function runPostSuccessFlow(
  opts: ProviderLoginOptions,
  provider: SupportedLoginProvider,
  success: LoginSuccess,
  copy: LoginCopy,
): Promise<ProviderLoginResult | null> {
  if (!opts.isCurrent()) return null;
  const models = await fetchProjectModels(opts.client, opts.projectId);
  if (!opts.isCurrent()) return null;

  const providerModels = (models?.models ?? []).filter(
    (row) => row.provider === provider.id && row.chatEligible !== false,
  );
  let effectiveDefault: ModelRefDto | undefined =
    success.defaultOffer?.current ?? models?.defaultModel;

  let selectedTarget: ModelRefDto | null =
    success.defaultOffer?.model ??
    (models?.defaultModel?.provider === provider.id ? models.defaultModel : null) ??
    (provider.connectDefault !== undefined &&
    providerModels.some((row) => row.modelId === provider.connectDefault)
      ? { provider: provider.id, modelId: provider.connectDefault }
      : providerModels[0] !== undefined
        ? { provider: provider.id, modelId: providerModels[0].modelId }
        : null);

  let defaultError: string | null = null;

  while (opts.isCurrent()) {
    const items: PickerItem<FinishAction>[] = [];
    const targetAlreadyDefault =
      selectedTarget !== null && sameModelRef(effectiveDefault, selectedTarget);
    const targetLabel = selectedTarget !== null ? modelDisplayLabel(selectedTarget, models) : "";

    if (selectedTarget !== null && !targetAlreadyDefault) {
      items.push({
        id: "set-default",
        label: copy.setDefaultLabel(targetLabel),
        value: "set-default",
        description: `${selectedTarget.provider}/${selectedTarget.modelId}`,
        detail: defaultError ?? copy.setDefaultDesc(opts.projectId),
      });
    }

    if (selectedTarget !== null) {
      items.push({
        id: "use-session",
        label: copy.useSessionLabel(targetLabel, !targetAlreadyDefault),
        value: "use-session",
        description: `${selectedTarget.provider}/${selectedTarget.modelId}`,
        ...(!targetAlreadyDefault ? { detail: copy.useSessionDesc } : {}),
      });
    }

    if (providerModels.length > 1) {
      items.push({
        id: "pick-model",
        label: copy.pickModelLabel(provider.label),
        value: "pick-model",
        description: `${providerModels.length}`,
      });
    }

    items.push({
      id: "done",
      label: selectedTarget !== null ? copy.doneKeepLabel : copy.doneLabel,
      value: "done",
    });

    const currentDefaultLabel =
      effectiveDefault !== undefined
        ? `${effectiveDefault.provider}/${effectiveDefault.modelId}`
        : undefined;

    const picked = await opts.screen.openPicker<FinishAction>({
      title: copy.finishTitle(provider.label),
      subtitle: defaultError ?? copy.finishSubtitle(success.applied, currentDefaultLabel),
      items,
      initialSelectedId: items[0]!.id,
      searchable: false,
    });
    if (!opts.isCurrent() || picked === null || picked.value === "done") return null;

    if (picked.value === "use-session" && selectedTarget !== null) {
      return { provider: selectedTarget.provider, modelId: selectedTarget.modelId };
    }

    if (picked.value === "pick-model") {
      const modelPicked = await opts.screen.openPicker<ModelRefDto>({
        title: copy.pickModelTitle(provider.label),
        subtitle: copy.pickModelSubtitle(opts.projectId),
        items: providerModels.map((row) => {
          const ref: ModelRefDto = { provider: row.provider, modelId: row.modelId };
          const label = row.displayName?.trim() || row.modelId;
          return {
            id: `${row.provider}/${row.modelId}`,
            label,
            value: ref,
            ...(label !== row.modelId ? { description: row.modelId } : {}),
            current: sameModelRef(effectiveDefault, ref),
            keywords: [row.modelId, row.displayName ?? "", row.provider],
          };
        }),
        ...(selectedTarget !== null
          ? { initialSelectedId: `${selectedTarget.provider}/${selectedTarget.modelId}` }
          : {}),
        searchable: true,
      });
      if (!opts.isCurrent()) return null;
      if (modelPicked !== null) {
        selectedTarget = modelPicked.value;
        defaultError = null;
      }
      continue;
    }

    if (picked.value === "set-default" && selectedTarget !== null) {
      try {
        const res = await opts.client.request<DefaultModelResponse>(
          "PUT",
          `/api/projects/${enc(opts.projectId)}/models/default`,
          { provider: selectedTarget.provider, modelId: selectedTarget.modelId },
        );
        if (!opts.isCurrent()) return null;
        const saved = res?.defaultModel ?? selectedTarget;
        effectiveDefault = saved;
        return { provider: saved.provider, modelId: saved.modelId };
      } catch (err) {
        if (!opts.isCurrent()) return null;
        defaultError = isUnsupportedServerError(err, "default")
          ? copy.defaultWriteUnsupported
          : copy.defaultWriteFailed(
              err instanceof ApiError
                ? err.detail || err.message
                : err instanceof Error
                  ? err.message
                  : String(err),
            );
      }
    }
  }

  return null;
}

/**
 * Interactive provider account sign-in wizard for the full-screen TUI.
 *
 * Returns `{ provider, modelId }` when sign-in succeeds and the user elects to use (or set as
 * Project default) a model, or `null` when cancelled, interrupted, or kept on the current model.
 */
export async function runProviderLogin(
  opts: ProviderLoginOptions,
): Promise<ProviderLoginResult | null> {
  if (!opts.isCurrent()) return null;

  const copy = getLoginCopy(opts.locale);
  const providers = getSupportedLoginProviders();
  if (providers.length === 0) return null;

  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  const maxWaitMs = Math.max(1_000, opts.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
  const promptInput = getPromptInput(opts.screen);
  const serverLabel = hostOf(opts.client.conn?.baseUrl ?? "") || "server";

  const canOpenUrl = (url: string): boolean =>
    validateAuthorizeUrl(url) !== null &&
    (opts.openBrowser !== undefined || resolveSafeBrowserCommand(url, platform, env) !== null);

  const invokeOpenBrowser = async (url: string): Promise<boolean> => {
    if (validateAuthorizeUrl(url) === null) return false;
    if (opts.openBrowser !== undefined) {
      try {
        return Boolean(await opts.openBrowser(url));
      } catch {
        return false;
      }
    }
    return spawnLocalBrowser(url, platform, env);
  };

  providerLoop: while (opts.isCurrent()) {
    // 1. Choose a supported first-party provider (no server auth requests yet).
    const chosenProvider = await opts.screen.openPicker<SupportedLoginProvider>({
      title: copy.providerPickerTitle,
      subtitle: copy.providerPickerSubtitle(opts.projectId, serverLabel),
      items: providers.map((provider) => ({
        id: provider.id,
        label: provider.label,
        value: provider,
        description: `${copy.methodLabel(provider.kind)} (${hostOf(provider.endpoint)})`,
        detail: copy.providerDetail(provider.kind, provider.endpoint, opts.projectId),
        keywords: [provider.id, provider.label, provider.endpoint, provider.kind],
      })),
      searchable: true,
    });
    if (!opts.isCurrent() || chosenProvider === null) return null;

    const provider = chosenProvider.value;

    // 2. Explicit review of provider, endpoint, and scope before creating any server auth flow.
    const reviewItems: PickerItem<ReviewAction>[] =
      provider.kind === "model-oauth"
        ? [
            {
              id: "start-callback",
              label: copy.startCallbackLabel,
              value: "start-callback",
              description: hostOf(provider.endpoint),
              detail: copy.startCallbackDesc,
            },
            {
              id: "start-manual",
              label: copy.startManualLabel,
              value: "start-manual",
              description: hostOf(provider.endpoint),
              detail: copy.startManualDesc,
            },
            { id: "back", label: copy.backLabel, value: "back" },
            { id: "cancel", label: copy.cancelLabel, value: "cancel" },
          ]
        : [
            {
              id: "start-bridge",
              label: copy.startBridgeLabel,
              value: "start-bridge",
              description: hostOf(provider.endpoint),
              detail: copy.startBridgeDesc,
            },
            { id: "back", label: copy.backLabel, value: "back" },
            { id: "cancel", label: copy.cancelLabel, value: "cancel" },
          ];

    const reviewChoice = await opts.screen.openPicker<ReviewAction>({
      title: copy.reviewTitle(provider.label),
      subtitle: copy.reviewSubtitle(provider.endpoint, opts.projectId),
      items: reviewItems,
      initialSelectedId: reviewItems[0]!.id,
      searchable: false,
    });
    if (!opts.isCurrent() || reviewChoice === null || reviewChoice.value === "cancel") return null;
    if (reviewChoice.value === "back") continue providerLoop;

    let requestedOAuthMode: ModelOAuthMode =
      reviewChoice.value === "start-manual" ? "manual" : "callback";
    let activeFlow: ActiveFlow | null = null;
    let pendingFailure: { readonly message: string; readonly retryableApply: boolean } | null =
      null;
    let browserOpened = false;
    let statusNote: string | null = null;

    const cancelActiveIfNeeded = async (): Promise<void> => {
      if (activeFlow !== null) {
        const toCancel = activeFlow;
        activeFlow = null;
        await cancelBridgeFlow(
          opts.client,
          opts.projectId,
          toCancel.provider.kind,
          toCancel.flowId,
        );
      }
    };

    const recordOutcome = (outcome: PollOutcome): LoginSuccess | null => {
      if (outcome.kind === "done") {
        activeFlow = null;
        return outcome.success;
      }
      if (outcome.kind === "pending") {
        statusNote = outcome.applying ? copy.statusApplying : copy.statusStillPending;
        return null;
      }
      if (!outcome.retryableApply || outcome.flowExpired) activeFlow = null;
      pendingFailure = { message: outcome.message, retryableApply: outcome.retryableApply };
      return null;
    };

    // 3. Flow lifecycle loop: start -> visible URL modal -> poll / manual code -> failure or finish.
    while (opts.isCurrent()) {
      if (pendingFailure !== null) {
        const failure = pendingFailure;
        pendingFailure = null;
        const failureItems: PickerItem<FailureAction>[] = [
          ...(failure.retryableApply && activeFlow !== null
            ? [
                {
                  id: "retry-apply",
                  label: copy.retryApplyLabel,
                  value: "retry-apply" as const,
                  detail: copy.retryApplyDesc,
                },
              ]
            : []),
          { id: "start-again", label: copy.startAgainLabel, value: "start-again" },
          { id: "choose-provider", label: copy.chooseProviderLabel, value: "choose-provider" },
          { id: "cancel", label: copy.closeLabel, value: "cancel" },
        ];

        const next = await opts.screen.openPicker<FailureAction>({
          title: copy.failureTitle(provider.label),
          subtitle: failure.message,
          items: failureItems,
          initialSelectedId: failureItems[0]!.id,
          searchable: false,
        });
        if (!opts.isCurrent() || next === null || next.value === "cancel") {
          await cancelActiveIfNeeded();
          return null;
        }
        if (next.value === "choose-provider") {
          await cancelActiveIfNeeded();
          continue providerLoop;
        }
        if (
          next.value === "retry-apply" &&
          activeFlow !== null &&
          activeFlow.provider.kind !== "model-oauth"
        ) {
          const retried = await retryBridgeApply(
            opts.client,
            opts.projectId,
            activeFlow.provider.kind,
            activeFlow.flowId,
            provider.label,
            copy,
          );
          if (!opts.isCurrent()) {
            await cancelActiveIfNeeded();
            return null;
          }
          const done = recordOutcome(retried);
          if (done !== null) return await runPostSuccessFlow(opts, provider, done, copy);
          continue;
        }
        await cancelActiveIfNeeded();
        browserOpened = false;
        statusNote = null;
        continue;
      }

      if (activeFlow === null) {
        const started = await startProviderFlow(
          opts.client,
          opts.projectId,
          provider,
          requestedOAuthMode,
          maxWaitMs,
          copy,
        );
        if (!opts.isCurrent()) {
          if (started.ok) {
            await cancelBridgeFlow(
              opts.client,
              opts.projectId,
              started.flow.provider.kind,
              started.flow.flowId,
            );
          }
          return null;
        }
        if (!started.ok) {
          pendingFailure = { message: started.message, retryableApply: false };
          continue;
        }
        activeFlow = started.flow;
        browserOpened = false;
        statusNote = activeFlow.redirectDowngraded ? copy.statusRedirectDowngraded : null;
      }

      const flow = activeFlow;
      const host = hostOf(flow.authorizeUrl);
      const browserAvailable = canOpenUrl(flow.authorizeUrl);
      const scopeDetail = copy.providerDetail(provider.kind, flow.authorizeUrl, opts.projectId);
      const flowItems: PickerItem<FlowAction>[] = [];

      if (browserAvailable) {
        flowItems.push({
          id: "open-browser",
          label: browserOpened ? copy.openBrowserAgainLabel : copy.openBrowserLabel,
          value: "open-browser",
          description: copy.openBrowserDesc(host),
          detail: statusNote ?? scopeDetail,
        });
      }

      if (flow.mode === "manual") {
        flowItems.push({
          id: "enter-code",
          label: copy.enterCodeLabel,
          value: "enter-code",
          description: copy.enterCodeDesc,
          detail: statusNote ?? scopeDetail,
        });
      } else {
        flowItems.push({
          id: "check-status",
          label: copy.checkStatusLabel,
          value: "check-status",
          description:
            statusNote === copy.statusApplying
              ? copy.checkStatusApplyingDesc
              : copy.checkStatusWaitingDesc,
          detail: statusNote ?? scopeDetail,
        });
      }

      if (
        flow.provider.kind === "model-oauth" &&
        flow.mode === "callback" &&
        !flow.redirectDowngraded
      ) {
        flowItems.push({
          id: "switch-manual",
          label: copy.switchManualLabel,
          value: "switch-manual",
          detail: copy.switchManualDesc,
        });
      }

      if (promptInput !== null) {
        flowItems.push({
          id: "view-url",
          label: copy.viewUrlLabel,
          value: "view-url",
          description: copy.viewUrlDesc,
          detail: flow.authorizeUrl,
        });
      }

      flowItems.push({ id: "cancel", label: copy.cancelLabel, value: "cancel" });

      const defaultSelectedId =
        browserAvailable && !browserOpened
          ? "open-browser"
          : flow.mode === "manual"
            ? "enter-code"
            : "check-status";

      const actionResult = await waitForFlowAction(
        opts,
        flow,
        flowItems,
        defaultSelectedId,
        copy,
        flow.mode !== "manual",
      );

      if (!opts.isCurrent()) {
        await cancelActiveIfNeeded();
        return null;
      }

      if (actionResult.source === "poll") {
        const done = recordOutcome(actionResult.outcome);
        if (done !== null) return await runPostSuccessFlow(opts, provider, done, copy);
        continue;
      }

      const choice = actionResult.choice;
      if (choice === null || choice === "cancel") {
        await cancelActiveIfNeeded();
        return null;
      }

      if (choice === "open-browser") {
        const opened = await invokeOpenBrowser(flow.authorizeUrl);
        if (!opts.isCurrent()) {
          await cancelActiveIfNeeded();
          return null;
        }
        browserOpened = opened;
        statusNote = opened ? copy.statusBrowserOpened : copy.statusBrowserFailed;
        continue;
      }

      if (choice === "view-url" && promptInput !== null) {
        await promptInput({
          title: copy.viewUrlTitle(provider.label),
          subtitle: copy.viewUrlSubtitle(host, opts.projectId),
          initialValue: flow.authorizeUrl,
          secret: false,
          allowEmpty: true,
        });
        if (!opts.isCurrent()) {
          await cancelActiveIfNeeded();
          return null;
        }
        continue;
      }

      if (choice === "switch-manual") {
        requestedOAuthMode = "manual";
        activeFlow = null;
        browserOpened = false;
        statusNote = null;
        continue;
      }

      if (choice === "check-status") {
        const outcome = await pollProviderFlow(opts.client, opts.projectId, flow, copy);
        if (!opts.isCurrent()) {
          await cancelActiveIfNeeded();
          return null;
        }
        const done = recordOutcome(outcome);
        if (done !== null) return await runPostSuccessFlow(opts, provider, done, copy);
        continue;
      }

      if (choice === "enter-code") {
        if (promptInput === null) {
          statusNote = copy.statusPromptUnavailable;
          continue;
        }
        const rawCode = await promptInput({
          title: copy.codePromptTitle(provider.label),
          subtitle: flow.authorizeUrl,
          placeholder: copy.codePromptPlaceholder,
          secret: true,
          allowEmpty: false,
        });
        if (!opts.isCurrent()) {
          await cancelActiveIfNeeded();
          return null;
        }
        if (rawCode === null) continue;

        const code = rawCode.trim();
        if (!AUTH_CODE_RE.test(code)) {
          statusNote = copy.statusInvalidCodeFormat;
          continue;
        }
        try {
          const res = await opts.client.request<ModelOAuthCodeResponse>(
            "POST",
            `${oauthPrefix(opts.projectId)}/${enc(flow.flowId)}/code`,
            { code },
          );
          if (!opts.isCurrent()) return null;
          if (res.ok) {
            activeFlow = null;
            return await runPostSuccessFlow(
              opts,
              provider,
              toSuccess(res.applied, res.defaultOffer),
              copy,
            );
          }
          // Server spent the PKCE verifier before exchanging the code; start a new flow.
          activeFlow = null;
          pendingFailure = { message: oauthErrorText(res.error, copy), retryableApply: false };
        } catch (err) {
          if (!opts.isCurrent()) return null;
          if (err instanceof ApiError && err.status === 400) {
            statusNote = copy.statusInvalidCodeFormat;
            continue;
          }
          activeFlow = null;
          pendingFailure = {
            message: describeRequestError(err, provider.label, copy, "code"),
            retryableApply: false,
          };
        }
      }
    }
  }

  return null;
}
