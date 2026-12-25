/**
 * First-step `/login` method choice picker and graceful `/login [provider]` routing for `runTui`.
 *
 * Bridges two real connection flows without a double menu:
 * - Sign in with account (`runProviderLogin` in `provider-login.ts`)
 * - API key or local endpoint (`runModelSetup` in `model-setup.ts`)
 *
 * Preserves `model-actions.ts` activation, model refresh, notice proxy, approval/generation
 * guards, `/logout`, and `/default`.
 */
import type { ModelsResponse } from "@prismshadow/penguin-server/cli";
import { MODEL_PROVIDERS, providerInfo } from "@prismshadow/penguin-server/model-catalog";
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import type { ModelTarget } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { ModelSetupRunner } from "./model-actions.js";
import { LOCAL_OLLAMA_GROUP } from "./model-setup-api.js";
import { runModelSetup } from "./model-setup.js";
import { formatSafeCommandError } from "./pi-commands.js";
import {
  getSupportedLoginProviders,
  runProviderLogin,
  type ProviderLoginOptions,
} from "./provider-login.js";
import type { PickerOptions, ScreenLocale } from "./screen/types.js";

/** Selected first-step authentication route inside `/login`. */
export type LoginMethodChoice = "account" | "api-key";

/** Signature matching `runProviderLogin` from `./provider-login.js`. */
export type ProviderLoginRunner = (
  opts: ProviderLoginOptions,
) => Promise<{ provider: string; modelId: string } | null>;

/** Optional edge-level runtime seams forwarded to `runProviderLogin`. */
export type ProviderLoginRuntimeOptions = Pick<
  ProviderLoginOptions,
  "openBrowser" | "pollIntervalMs" | "maxWaitMs" | "platform" | "env"
>;

/** Route resolved for `/login <provider>` against catalog and configured Project providers. */
export type LoginProviderRoute =
  | { readonly kind: "account_or_key"; readonly provider: string }
  | { readonly kind: "api_key_target"; readonly target: ModelTarget }
  | { readonly kind: "api_key_wizard"; readonly provider: string }
  | { readonly kind: "unknown" };

interface LoginMethodCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly subtitleForProvider: (provider: string) => string;
  readonly accountLabel: string;
  readonly accountDescription: string;
  readonly accountDetail: string;
  readonly apiKeyLabel: string;
  readonly apiKeyDescription: string;
  readonly apiKeyDetail: string;
}

const EN_COPY: LoginMethodCopy = {
  title: "Connect a provider",
  subtitle: "Choose how to sign in or configure a model",
  subtitleForProvider: (provider) => `Choose how to connect ${provider}`,
  accountLabel: "Sign in with account",
  accountDescription: "OAuth or platform account sign-in",
  accountDetail: "Sign in with a supported provider account in your browser",
  apiKeyLabel: "API key or local endpoint",
  apiKeyDescription: "Enter an API key, custom gateway, or Ollama",
  apiKeyDetail: "Configure a provider API key, OpenAI-compatible endpoint, or local model",
};

const ZH_COPY: LoginMethodCopy = {
  title: "连接模型供应商",
  subtitle: "选择登录或配置方式",
  subtitleForProvider: (provider) => `选择 ${provider} 的连接方式`,
  accountLabel: "账号登录",
  accountDescription: "通过 OAuth 或平台账号授权登录",
  accountDetail: "在浏览器中登录支持的供应商账号并自动配置模型",
  apiKeyLabel: "API Key 或本地端点",
  apiKeyDescription: "输入 API Key、自定义网关或本地 Ollama",
  apiKeyDetail: "配置供应商 API Key、OpenAI 兼容接口或本地模型端点",
};

function getCopy(locale: ScreenLocale): LoginMethodCopy {
  return locale === "zh" ? ZH_COPY : EN_COPY;
}

/** Builds the two-route first-step `/login` method picker options. */
export function buildLoginMethodPickerOptions(
  locale: ScreenLocale,
  providerLabel?: string,
): PickerOptions<LoginMethodChoice> {
  const copy = getCopy(locale);
  return {
    title: copy.title,
    subtitle: providerLabel ? copy.subtitleForProvider(providerLabel) : copy.subtitle,
    searchable: false,
    initialSelectedId: "account",
    items: [
      {
        id: "account",
        label: copy.accountLabel,
        description: copy.accountDescription,
        detail: copy.accountDetail,
        value: "account",
        keywords: ["account", "oauth", "sign in", "browser", "login", "账号", "登录", "授权"],
      },
      {
        id: "api-key",
        label: copy.apiKeyLabel,
        description: copy.apiKeyDescription,
        detail: copy.apiKeyDetail,
        value: "api-key",
        keywords: ["api", "key", "token", "endpoint", "ollama", "local", "custom", "密钥", "本地"],
      },
    ],
  };
}

/**
 * Resolves `/login <provider>` cleanly without treating unknown strings as valid providers:
 * - Providers offering first-party account sign-in open the two-route login picker.
 * - Known catalog providers (`MODEL_PROVIDERS`, `ollama`, `custom`) or providers already configured
 *   in the Project open API-key / local-endpoint setup (targeting an unready or sole configured
 *   model when available).
 * - Unrecognized strings return `{ kind: "unknown" }` so the caller emits usage guidance without
 *   echoing untrusted input.
 */
export function resolveLoginProviderRoute(
  rawProvider: string,
  cachedModels: ModelsResponse | undefined,
): LoginProviderRoute {
  const normalized = rawProvider.trim().toLowerCase();
  if (normalized.length === 0) return { kind: "unknown" };

  const supportedAccount = getSupportedLoginProviders().find(
    (entry) => entry.id.toLowerCase() === normalized || entry.label.toLowerCase() === normalized,
  );
  if (supportedAccount !== undefined) {
    return { kind: "account_or_key", provider: supportedAccount.id };
  }

  let matchedProvider: string | undefined;
  if (cachedModels !== undefined) {
    const providerKeys = Object.keys(cachedModels.providers ?? {});
    matchedProvider = providerKeys.find((key) => key.toLowerCase() === normalized);
    if (matchedProvider === undefined) {
      matchedProvider = cachedModels.models.find(
        (m) => m.provider.toLowerCase() === normalized,
      )?.provider;
    }
  }
  if (matchedProvider === undefined) {
    const catalogMatch =
      providerInfo(normalized) ??
      MODEL_PROVIDERS.find(
        (p) => p.id.toLowerCase() === normalized || p.label.toLowerCase() === normalized,
      );
    if (catalogMatch !== undefined) {
      matchedProvider = catalogMatch.id;
    } else if (normalized === LOCAL_OLLAMA_GROUP || normalized === "custom") {
      matchedProvider = normalized;
    }
  }

  if (matchedProvider === undefined) {
    return { kind: "unknown" };
  }

  if (cachedModels !== undefined) {
    const chatRows = cachedModels.models.filter(
      (m) => m.provider === matchedProvider && m.chatEligible !== false,
    );
    const unready = chatRows.find(
      (m) =>
        modelReadiness(cachedModels, { provider: m.provider, modelId: m.modelId }).kind !== "ready",
    );
    if (unready !== undefined) {
      return {
        kind: "api_key_target",
        target: { provider: unready.provider, modelId: unready.modelId },
      };
    }
    if (chatRows.length === 1) {
      return {
        kind: "api_key_target",
        target: { provider: chatRows[0]!.provider, modelId: chatRows[0]!.modelId },
      };
    }
  }

  return { kind: "api_key_wizard", provider: matchedProvider };
}

export interface LoginMethodControllerOptions {
  readonly apiKeySetup?: ModelSetupRunner;
  readonly accountLogin?: ProviderLoginRunner;
  readonly accountLoginOptions?: ProviderLoginRuntimeOptions;
}

export interface LoginMethodController {
  /** `ModelSetupRunner` wired into `createModelActionsController`. */
  readonly runner: ModelSetupRunner;
  /** Runs the next `login` invocation with an optional provider subtitle in the method picker. */
  withProviderSubtitle<T>(provider: string, run: () => Promise<T>): Promise<T>;
  /** Runs the next `login` invocation directly through API key setup without the method picker. */
  runDirectApiKey<T>(run: () => Promise<T>): Promise<T>;
}

/**
 * Wraps `runModelSetup` and `runProviderLogin` behind one `ModelSetupRunner` so normal `/login`,
 * `Ctrl+L` "Add or connect model", and `/settings` "Model setup" all offer both authentication
 * routes with a single first-step picker while `/logout`, `/default`, and targeted
 * `/login provider/model_id` bypass it cleanly.
 */
export function createLoginMethodController(
  options: LoginMethodControllerOptions = {},
): LoginMethodController {
  const apiKeySetup = options.apiKeySetup ?? runModelSetup;
  const accountLogin = options.accountLogin ?? runProviderLogin;
  const accountLoginOptions = options.accountLoginOptions;

  let bypassPickerOnce = false;
  let providerSubtitleOnce: string | undefined;

  const runner: ModelSetupRunner = async (opts) => {
    const skipPicker = bypassPickerOnce;
    const providerSubtitle = providerSubtitleOnce;
    bypassPickerOnce = false;
    providerSubtitleOnce = undefined;

    if (opts.mode !== "login" || opts.target !== undefined || skipPicker) {
      return await apiKeySetup(opts);
    }

    if (!opts.isCurrent() || opts.screen.hasActiveApproval()) {
      return null;
    }

    const picked = await opts.screen.openPicker(
      buildLoginMethodPickerOptions(opts.locale, providerSubtitle),
    );
    if (!picked || !opts.isCurrent() || opts.screen.hasActiveApproval()) {
      return null;
    }

    if (picked.value === "api-key") {
      return await apiKeySetup(opts);
    }

    try {
      return await accountLogin({
        screen: opts.screen,
        client: opts.client,
        projectId: opts.projectId,
        locale: opts.locale,
        isCurrent: opts.isCurrent,
        ...(accountLoginOptions ?? {}),
      });
    } catch (err) {
      if (opts.isCurrent()) {
        const safe = formatSafeCommandError(err);
        opts.screen.upsertItem({
          id: "provider-login-error",
          kind: "notice",
          text: safe.message,
          tone: "error",
        });
      }
      return null;
    }
  };

  const withProviderSubtitle = async <T>(provider: string, run: () => Promise<T>): Promise<T> => {
    providerSubtitleOnce = provider;
    try {
      const pending = run();
      providerSubtitleOnce = undefined;
      return await pending;
    } finally {
      providerSubtitleOnce = undefined;
    }
  };

  const runDirectApiKey = async <T>(run: () => Promise<T>): Promise<T> => {
    bypassPickerOnce = true;
    try {
      const pending = run();
      bypassPickerOnce = false;
      return await pending;
    } finally {
      bypassPickerOnce = false;
    }
  };

  return {
    runner,
    withProviderSubtitle,
    runDirectApiKey,
  };
}
