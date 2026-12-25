/**
 * Bilingual (`en` / `zh`) copy for the interactive in-terminal model setup wizard
 * (`/login`, `/logout`, `/default`).
 */
import type { ScreenLocale } from "./screen/types.js";

export type SetupAuthBadge = "ready" | "provider" | "model" | "env" | "keyless" | "no_key";

export interface ModelSetupCopy {
  readonly locale: ScreenLocale;
  readonly originLocal: string;
  readonly originRemote: string;
  readonly scopeProvider: (projectId: string, providerLabel: string) => string;
  readonly scopeModel: (projectId: string, modelLabel: string) => string;
  readonly endpointDefaultLabel: string;
  readonly secretContextLine: (origin: string, scope: string, endpoint: string) => string;
  readonly authBadge: (kind: SetupAuthBadge) => string;
  readonly presetBadge: string;
  readonly defaultBadge: string;
  readonly modelCount: (count: number) => string;
  readonly customEndpointOption: {
    readonly label: string;
    readonly description: string;
    readonly detail: string;
  };
  readonly ollamaOption: {
    readonly label: string;
    readonly description: string;
    readonly detail: string;
  };
  readonly customModelOption: {
    readonly label: string;
    readonly description: string;
  };
  readonly providerPicker: {
    readonly title: string;
    readonly subtitle: (origin: string, projectId: string) => string;
    readonly placeholder: string;
    readonly empty: string;
  };
  readonly modelPicker: {
    readonly title: (providerLabel: string) => string;
    readonly subtitle: (endpoint: string) => string;
    readonly placeholder: string;
    readonly empty: string;
  };
  readonly protocolPicker: {
    readonly title: string;
    readonly subtitle: (baseUrl: string) => string;
    readonly descriptions: Readonly<Record<string, string>>;
  };
  readonly prompts: {
    readonly apiKeyTitle: (label: string) => string;
    readonly apiKeyPlaceholder: string;
    readonly apiKeyOptionalPlaceholder: string;
    readonly apiKeyKeepPlaceholder: string;
    readonly apiKeyRequiredError: string;
    readonly baseUrlTitle: string;
    readonly baseUrlSubtitle: (origin: string) => string;
    readonly baseUrlPlaceholder: string;
    readonly baseUrlInvalidError: string;
    readonly ollamaUrlTitle: string;
    readonly ollamaUrlSubtitle: (origin: string) => string;
    readonly ollamaUrlLoopbackError: string;
    readonly groupNameTitle: string;
    readonly groupNameSubtitle: (baseUrl: string) => string;
    readonly groupNamePlaceholder: string;
    readonly groupNameInvalidError: string;
    readonly groupNameBuiltinError: (name: string) => string;
    readonly groupNameConflictError: (name: string, existingUrl: string) => string;
    readonly modelIdTitle: (providerLabel: string) => string;
    readonly modelIdSubtitle: (endpoint: string) => string;
    readonly modelIdPlaceholder: string;
    readonly ollamaModelPlaceholder: string;
    readonly modelIdEmptyError: string;
    readonly modelIdTooLongError: string;
    readonly modelIdControlCharsError: string;
    readonly modelIdUnroutableError: (modelId: string) => string;
    readonly modelIdUnaddableError: (providerLabel: string) => string;
  };
  readonly credentialAction: {
    readonly title: (modelLabel: string) => string;
    readonly subtitle: (currentStatus: string, endpoint: string) => string;
    readonly keepLabel: string;
    readonly keepDetail: (currentStatus: string) => string;
    readonly keylessLabel: string;
    readonly keylessDetail: (endpoint: string) => string;
    readonly replaceLabel: string;
    readonly replaceDetail: (scope: string) => string;
    readonly enterOptionalLabel: string;
    readonly enterOptionalDetail: (scope: string) => string;
  };
  readonly confirm: {
    readonly saveTitle: string;
    readonly saveLabel: string;
    readonly cancelLabel: string;
    readonly logoutTitle: string;
    readonly logoutConfirmLabel: (scopeLabel: string) => string;
    readonly logoutCancelLabel: string;
    readonly defaultTitle: string;
    readonly defaultConfirmLabel: (modelLabel: string) => string;
    readonly summaryLine: (origin: string, scope: string, endpoint: string) => string;
    readonly credentialNewHidden: string;
    readonly credentialKeepExisting: (masked?: string) => string;
    readonly credentialKeyless: string;
    readonly credentialOllamaPlaceholder: string;
    readonly saveDetail: (modelLabel: string, credentialSummary: string) => string;
    readonly logoutDetail: (masked: string, affectedNote: string) => string;
    readonly defaultDetail: (currentDefault: string | undefined, nextDefault: string) => string;
  };
  readonly offerDefault: {
    readonly title: string;
    readonly subtitle: (origin: string, projectId: string) => string;
    readonly setLabel: (modelLabel: string) => string;
    readonly setDetail: (currentDefault: string | undefined) => string;
    readonly keepLabel: string;
    readonly keepDetail: (currentDefault: string | undefined) => string;
  };
  readonly logoutPicker: {
    readonly title: string;
    readonly subtitle: (origin: string, projectId: string) => string;
    readonly placeholder: string;
    readonly providerBadge: string;
    readonly modelBadge: string;
    readonly providerDetail: (origin: string, endpoint: string, rowCount: number) => string;
    readonly modelDetail: (origin: string, endpoint: string, fallbackNote: string) => string;
    readonly modelFallbackProvider: string;
    readonly modelFallbackNone: string;
    readonly affectedProviderNote: (rowCount: number) => string;
    readonly affectedModelNote: string;
  };
  readonly defaultPicker: {
    readonly title: string;
    readonly subtitle: (origin: string, projectId: string, unavailableCount: number) => string;
    readonly placeholder: string;
    readonly detail: (endpoint: string, keyStatus: string) => string;
  };
  readonly notices: {
    readonly approvalInProgress: string;
    readonly savedLogin: (modelLabel: string, scope: string) => string;
    readonly savedDefault: (modelLabel: string) => string;
    readonly alreadyDefault: (modelLabel: string) => string;
    readonly targetAlreadyReady: (modelLabel: string) => string;
    readonly targetNotAddable: (modelLabel: string, providerLabel: string) => string;
    readonly logoutNoneSaved: (hasEnvFallback: boolean) => string;
    readonly logoutCleared: (scopeLabel: string) => string;
    readonly logoutAlreadyGone: (scopeLabel: string) => string;
    readonly defaultNoneUsable: string;
    readonly defaultTargetUnavailable: (modelLabel: string) => string;
    readonly concurrentHostConflict: (groupName: string) => string;
    readonly defaultOfferFailed: (detail: string) => string;
    readonly errorUnauthorized: string;
    readonly errorForbiddenOwner: string;
    readonly errorNetwork: (origin: string) => string;
    readonly errorGeneric: (detail: string) => string;
  };
}

const EN_COPY: ModelSetupCopy = {
  locale: "en",
  originLocal: "local",
  originRemote: "remote",
  scopeProvider: (projectId, providerLabel) => `Project ${projectId} / ${providerLabel} group`,
  scopeModel: (projectId, modelLabel) => `Project ${projectId} / model ${modelLabel} only`,
  endpointDefaultLabel: "provider default endpoint",
  secretContextLine: (origin, scope, endpoint) =>
    `Server ${origin}  Scope: ${scope}  Endpoint: ${endpoint}`,
  authBadge: (kind) => {
    switch (kind) {
      case "ready":
        return "ready";
      case "provider":
        return "group key";
      case "model":
        return "model key";
      case "env":
        return "server env";
      case "keyless":
        return "keyless";
      case "no_key":
        return "no key";
    }
  },
  presetBadge: "preset",
  defaultBadge: "default",
  modelCount: (count) => `${count} ${count === 1 ? "model" : "models"}`,
  customEndpointOption: {
    label: "Custom OpenAI-compatible endpoint",
    description: "Add a custom base URL, protocol, and model ID",
    detail: "Saves to a dedicated group or per-model entry without touching other providers.",
  },
  ollamaOption: {
    label: "Local Ollama (keyless)",
    description: "http://127.0.0.1:11434/v1",
    detail: "Connects a local Ollama model on loopback without asking for an API key.",
  },
  customModelOption: {
    label: "+ Enter custom model ID",
    description: "Add a model ID served by this provider",
  },
  providerPicker: {
    title: "Configure model provider (/login)",
    subtitle: (origin, projectId) => `Server ${origin}  Project ${projectId}`,
    placeholder: "Filter providers...",
    empty: "No providers available.",
  },
  modelPicker: {
    title: (providerLabel) => `Select model (${providerLabel})`,
    subtitle: (endpoint) => `Endpoint: ${endpoint}`,
    placeholder: "Filter models...",
    empty: "No chat models in this provider.",
  },
  protocolPicker: {
    title: "Select API protocol",
    subtitle: (baseUrl) => `Endpoint: ${baseUrl}`,
    descriptions: {
      "openai-chat": "OpenAI Chat Completions (/chat/completions)",
      "openai-responses": "OpenAI Responses (/responses)",
      "ant-messages": "Anthropic Messages (/v1/messages)",
      "google-genai": "Google GenAI (/v1beta/models)",
      "openai-chat-vllm-adapter": "vLLM Chat Completions (/chat/completions, keyless)",
      mmsp: "MMSP server (/stream, keyless)",
    },
  },
  prompts: {
    apiKeyTitle: (label) => `API key for ${label}`,
    apiKeyPlaceholder: "Paste API key (input hidden)",
    apiKeyOptionalPlaceholder: "Optional API key (leave blank for keyless)",
    apiKeyKeepPlaceholder: "Leave blank to keep existing group key",
    apiKeyRequiredError: "API key cannot be empty.",
    baseUrlTitle: "Endpoint base URL",
    baseUrlSubtitle: (origin) =>
      `Server ${origin}  Absolute http:// or https:// URL (e.g. https://api.example.com/v1)`,
    baseUrlPlaceholder: "https://api.example.com/v1",
    baseUrlInvalidError: "Enter an absolute http:// or https:// URL.",
    ollamaUrlTitle: "Local Ollama endpoint",
    ollamaUrlSubtitle: (origin) =>
      `Server ${origin}  Loopback URL only (localhost, 127.0.0.1, or ::1)`,
    ollamaUrlLoopbackError:
      "Keyless Ollama only allows a loopback URL (localhost, 127.0.0.1, ::1). Use Custom endpoint for remote hosts.",
    groupNameTitle: "Provider group name",
    groupNameSubtitle: (baseUrl) =>
      `Lowercase letters, digits, "-" and "_" (up to 32 chars) for ${baseUrl}`,
    groupNamePlaceholder: "e.g. together or custom",
    groupNameInvalidError:
      'Use 1-32 lowercase letters, digits, "-" or "_", starting with a letter or digit.',
    groupNameBuiltinError: (name) =>
      `"${name}" is a built-in provider. Pick another group name or use "custom".`,
    groupNameConflictError: (name, existingUrl) =>
      `Group "${name}" already points to ${existingUrl}. Pick a new name so credentials stay isolated by host.`,
    modelIdTitle: (providerLabel) => `Model ID (${providerLabel})`,
    modelIdSubtitle: (endpoint) => `Exact model ID expected by ${endpoint}`,
    modelIdPlaceholder: "e.g. gpt-4o-mini or qwen3-32b",
    ollamaModelPlaceholder: "e.g. qwen3.5:0.8b or llama3.2",
    modelIdEmptyError: "Model ID cannot be empty.",
    modelIdTooLongError: "Model ID must be at most 200 characters.",
    modelIdControlCharsError: "Model ID cannot contain control characters.",
    modelIdUnroutableError: (modelId) =>
      `"${modelId}" has no known vendor prefix for this group. Use Custom endpoint instead.`,
    modelIdUnaddableError: (providerLabel) =>
      `${providerLabel} only accepts built-in catalog models. Use Custom endpoint instead.`,
  },
  credentialAction: {
    title: (modelLabel) => `Credentials for ${modelLabel}`,
    subtitle: (currentStatus, endpoint) => `Current: ${currentStatus}  Endpoint: ${endpoint}`,
    keepLabel: "Keep current credential",
    keepDetail: (currentStatus) => `Activate without changing stored keys (${currentStatus})`,
    keylessLabel: "Continue without API key",
    keylessDetail: (endpoint) => `Calls ${endpoint} keyless`,
    replaceLabel: "Enter a new API key",
    replaceDetail: (scope) => `Updates ${scope} after confirmation`,
    enterOptionalLabel: "Enter an API key (optional)",
    enterOptionalDetail: (scope) => `Store a key on ${scope} if your local server requires auth`,
  },
  confirm: {
    saveTitle: "Confirm model configuration",
    saveLabel: "Save configuration",
    cancelLabel: "Cancel (no changes)",
    logoutTitle: "Confirm credential removal",
    logoutConfirmLabel: (scopeLabel) => `Clear API key for ${scopeLabel}`,
    logoutCancelLabel: "Cancel (keep saved credential)",
    defaultTitle: "Confirm Project default model",
    defaultConfirmLabel: (modelLabel) => `Set ${modelLabel} as Project default`,
    summaryLine: (origin, scope, endpoint) =>
      `Server ${origin}  Scope: ${scope}  Endpoint: ${endpoint}`,
    credentialNewHidden: "New API key (hidden)",
    credentialKeepExisting: (masked) =>
      masked ? `Keep existing key (${masked})` : "Keep existing key",
    credentialKeyless: "No API key (keyless)",
    credentialOllamaPlaceholder: 'Local Ollama placeholder ("ollama" for openai-chat)',
    saveDetail: (modelLabel, credentialSummary) =>
      `Model: ${modelLabel}  Auth: ${credentialSummary}`,
    logoutDetail: (masked, affectedNote) => `Stored key ${masked}  ${affectedNote}`,
    defaultDetail: (currentDefault, nextDefault) =>
      currentDefault ? `Current: ${currentDefault} -> New: ${nextDefault}` : `New: ${nextDefault}`,
  },
  offerDefault: {
    title: "Set as Project default model?",
    subtitle: (origin, projectId) => `Server ${origin}  Project ${projectId}`,
    setLabel: (modelLabel) => `Set ${modelLabel} as Project default`,
    setDetail: (currentDefault) =>
      currentDefault
        ? `Replaces current default (${currentDefault}) for new Sessions`
        : "New Sessions in this Project will start on this model",
    keepLabel: "Keep current Project default",
    keepDetail: (currentDefault) =>
      currentDefault ? `Keep ${currentDefault} as default` : "Leave Project default unset",
  },
  logoutPicker: {
    title: "Clear a saved API key (/logout)",
    subtitle: (origin, projectId) =>
      `Server ${origin}  Project ${projectId}  Clears only the selected credential`,
    placeholder: "Filter saved credentials...",
    providerBadge: "group key",
    modelBadge: "model key",
    providerDetail: (origin, endpoint, rowCount) =>
      `Server ${origin}  Endpoint: ${endpoint}  Used by ${rowCount} ${rowCount === 1 ? "model" : "models"}`,
    modelDetail: (origin, endpoint, fallbackNote) =>
      `Server ${origin}  Endpoint: ${endpoint}  ${fallbackNote}`,
    modelFallbackProvider: "Model will fall back to its group key if one reaches it.",
    modelFallbackNone: "Clears only this model's own key.",
    affectedProviderNote: (rowCount) =>
      `Clears only this group key (${rowCount} ${rowCount === 1 ? "model" : "models"} inherit it; model-own keys stay).`,
    affectedModelNote: "Clears only this model's own key; other models and group keys stay.",
  },
  defaultPicker: {
    title: "Select Project default model (/default)",
    subtitle: (origin, projectId, unavailableCount) =>
      unavailableCount > 0
        ? `Server ${origin}  Project ${projectId}  (${unavailableCount} without key hidden; run /login)`
        : `Server ${origin}  Project ${projectId}`,
    placeholder: "Filter ready models...",
    detail: (endpoint, keyStatus) => `Endpoint: ${endpoint}  Auth: ${keyStatus}`,
  },
  notices: {
    approvalInProgress: "Answer the pending tool approval before changing model configuration.",
    savedLogin: (modelLabel, scope) => `Saved ${modelLabel} (${scope}).`,
    savedDefault: (modelLabel) => `Project default model set to ${modelLabel}.`,
    alreadyDefault: (modelLabel) => `${modelLabel} is already the Project default model.`,
    targetAlreadyReady: (modelLabel) => `${modelLabel} is already configured and ready.`,
    targetNotAddable: (modelLabel, providerLabel) =>
      `${modelLabel} cannot be added to ${providerLabel} because it only accepts built-in catalog models. Run /login and pick Custom OpenAI-compatible endpoint.`,
    logoutNoneSaved: (hasEnvFallback) =>
      hasEnvFallback
        ? "No saved API keys to clear in this Project. Keys from the server environment are not modified."
        : "No saved API keys to clear in this Project.",
    logoutCleared: (scopeLabel) => `Cleared saved API key for ${scopeLabel}.`,
    logoutAlreadyGone: (scopeLabel) =>
      `No changes made: ${scopeLabel} no longer exists on the server.`,
    defaultNoneUsable: "No ready models are available for this Project yet. Run /login first.",
    defaultTargetUnavailable: (modelLabel) =>
      `${modelLabel} has no usable credential yet. Run /login to configure it first.`,
    concurrentHostConflict: (groupName) =>
      `Save aborted: group "${groupName}" was changed on the server to a different endpoint. Retry with a new group name.`,
    defaultOfferFailed: (detail) =>
      `Model credentials were saved, but updating the Project default failed: ${detail}`,
    errorUnauthorized: "Server authentication failed (401). Check your CLI token or sign in again.",
    errorForbiddenOwner: "Only the Project owner can change model configuration or credentials.",
    errorNetwork: (origin) => `Could not reach server ${origin}. Check that the server is running.`,
    errorGeneric: (detail) => `Model setup failed: ${detail}`,
  },
};

const ZH_COPY: ModelSetupCopy = {
  locale: "zh",
  originLocal: "本机",
  originRemote: "远程",
  scopeProvider: (projectId, providerLabel) => `Project ${projectId} / ${providerLabel} 分组`,
  scopeModel: (projectId, modelLabel) => `Project ${projectId} / 仅模型 ${modelLabel}`,
  endpointDefaultLabel: "供应商默认端点",
  secretContextLine: (origin, scope, endpoint) =>
    `服务端 ${origin}  作用范围：${scope}  端点：${endpoint}`,
  authBadge: (kind) => {
    switch (kind) {
      case "ready":
        return "就绪";
      case "provider":
        return "分组密钥";
      case "model":
        return "单独密钥";
      case "env":
        return "环境变量";
      case "keyless":
        return "免密钥";
      case "no_key":
        return "未配置密钥";
    }
  },
  presetBadge: "内置预设",
  defaultBadge: "默认",
  modelCount: (count) => `${count} 个模型`,
  customEndpointOption: {
    label: "自定义 OpenAI 兼容端点",
    description: "配置自定义 Base URL、协议与模型 ID",
    detail: "保存到独立分组或单模型条目，不影响其他供应商。",
  },
  ollamaOption: {
    label: "本机 Ollama（免密钥）",
    description: "http://127.0.0.1:11434/v1",
    detail: "通过本机回环地址接入 Ollama 模型，无需输入 API Key。",
  },
  customModelOption: {
    label: "+ 输入自定义模型 ID",
    description: "在该供应商下添加指定模型 ID",
  },
  providerPicker: {
    title: "配置模型供应商（/login）",
    subtitle: (origin, projectId) => `服务端 ${origin}  Project ${projectId}`,
    placeholder: "筛选供应商……",
    empty: "没有可用的供应商。",
  },
  modelPicker: {
    title: (providerLabel) => `选择模型（${providerLabel}）`,
    subtitle: (endpoint) => `端点：${endpoint}`,
    placeholder: "筛选模型……",
    empty: "该供应商下没有对话模型。",
  },
  protocolPicker: {
    title: "选择 API 协议",
    subtitle: (baseUrl) => `端点：${baseUrl}`,
    descriptions: {
      "openai-chat": "OpenAI Chat Completions（/chat/completions）",
      "openai-responses": "OpenAI Responses（/responses）",
      "ant-messages": "Anthropic Messages（/v1/messages）",
      "google-genai": "Google GenAI（/v1beta/models）",
      "openai-chat-vllm-adapter": "vLLM Chat Completions（/chat/completions，免密钥）",
      mmsp: "MMSP 服务端（/stream，免密钥）",
    },
  },
  prompts: {
    apiKeyTitle: (label) => `输入 ${label} 的 API Key`,
    apiKeyPlaceholder: "粘贴 API Key（输入已隐藏）",
    apiKeyOptionalPlaceholder: "可选 API Key（留空表示免密钥）",
    apiKeyKeepPlaceholder: "留空以保留当前分组密钥",
    apiKeyRequiredError: "API Key 不能为空。",
    baseUrlTitle: "端点 Base URL",
    baseUrlSubtitle: (origin) =>
      `服务端 ${origin}  请输入完整的 http:// 或 https:// 地址（例如 https://api.example.com/v1）`,
    baseUrlPlaceholder: "https://api.example.com/v1",
    baseUrlInvalidError: "请输入合法的 http:// 或 https:// 绝对地址。",
    ollamaUrlTitle: "本机 Ollama 端点地址",
    ollamaUrlSubtitle: (origin) =>
      `服务端 ${origin}  仅允许回环地址（localhost、127.0.0.1 或 ::1）`,
    ollamaUrlLoopbackError:
      "免密钥 Ollama 仅支持本机回环地址（localhost、127.0.0.1、::1）。远程主机请使用自定义端点。",
    groupNameTitle: "供应商分组名称",
    groupNameSubtitle: (baseUrl) =>
      `用于 ${baseUrl} 的分组名（小写字母、数字、- 和 _，最多 32 位）`,
    groupNamePlaceholder: "例如 together 或 custom",
    groupNameInvalidError: "请输入 1-32 位小写字母、数字、- 或 _，且以字母或数字开头。",
    groupNameBuiltinError: (name) => `「${name}」是内置供应商名称。请换一个分组名，或使用 custom。`,
    groupNameConflictError: (name, existingUrl) =>
      `分组「${name}」已指向 ${existingUrl}。请使用新分组名，避免凭证跨主机混用。`,
    modelIdTitle: (providerLabel) => `模型 ID（${providerLabel}）`,
    modelIdSubtitle: (endpoint) => `请输入 ${endpoint} 接受的准确模型 ID`,
    modelIdPlaceholder: "例如 gpt-4o-mini 或 qwen3-32b",
    ollamaModelPlaceholder: "例如 qwen3.5:0.8b 或 llama3.2",
    modelIdEmptyError: "模型 ID 不能为空。",
    modelIdTooLongError: "模型 ID 长度不能超过 200 个字符。",
    modelIdControlCharsError: "模型 ID 不能包含控制字符。",
    modelIdUnroutableError: (modelId) =>
      `「${modelId}」没有该厂商分组可识别的模型前缀。请改用自定义端点。`,
    modelIdUnaddableError: (providerLabel) =>
      `${providerLabel} 仅支持内置目录模型。请改用自定义端点。`,
  },
  credentialAction: {
    title: (modelLabel) => `${modelLabel} 的凭证设置`,
    subtitle: (currentStatus, endpoint) => `当前：${currentStatus}  端点：${endpoint}`,
    keepLabel: "沿用当前凭证",
    keepDetail: (currentStatus) => `不修改已保存密钥，直接启用（${currentStatus}）`,
    keylessLabel: "免密钥继续",
    keylessDetail: (endpoint) => `无密钥调用 ${endpoint}`,
    replaceLabel: "输入新的 API Key",
    replaceDetail: (scope) => `确认后更新 ${scope}`,
    enterOptionalLabel: "输入 API Key（可选）",
    enterOptionalDetail: (scope) => `如果本地服务开启了鉴权，可为 ${scope} 保存密钥`,
  },
  confirm: {
    saveTitle: "确认保存模型配置",
    saveLabel: "确认保存",
    cancelLabel: "取消（不保存）",
    logoutTitle: "确认清除凭证",
    logoutConfirmLabel: (scopeLabel) => `清除 ${scopeLabel} 的 API Key`,
    logoutCancelLabel: "取消（保留当前凭证）",
    defaultTitle: "确认更改 Project 默认模型",
    defaultConfirmLabel: (modelLabel) => `将 ${modelLabel} 设为 Project 默认模型`,
    summaryLine: (origin, scope, endpoint) =>
      `服务端 ${origin}  作用范围：${scope}  端点：${endpoint}`,
    credentialNewHidden: "新输入的 API Key（已隐藏）",
    credentialKeepExisting: (masked) => (masked ? `沿用已有密钥（${masked}）` : "沿用已有密钥"),
    credentialKeyless: "无 API Key（免密钥）",
    credentialOllamaPlaceholder: "本机 Ollama 占位值（openai-chat 所需的 ollama）",
    saveDetail: (modelLabel, credentialSummary) =>
      `模型：${modelLabel}  鉴权：${credentialSummary}`,
    logoutDetail: (masked, affectedNote) => `已存密钥 ${masked}  ${affectedNote}`,
    defaultDetail: (currentDefault, nextDefault) =>
      currentDefault
        ? `当前：${currentDefault} -> 新默认：${nextDefault}`
        : `新默认：${nextDefault}`,
  },
  offerDefault: {
    title: "是否设为 Project 默认模型？",
    subtitle: (origin, projectId) => `服务端 ${origin}  Project ${projectId}`,
    setLabel: (modelLabel) => `将 ${modelLabel} 设为 Project 默认模型`,
    setDetail: (currentDefault) =>
      currentDefault
        ? `将替换当前默认模型（${currentDefault}），新 Session 将默认使用它`
        : "该 Project 下新建的 Session 将默认使用此模型",
    keepLabel: "保持当前默认模型不变",
    keepDetail: (currentDefault) =>
      currentDefault ? `继续保持 ${currentDefault}` : "暂不设置默认模型",
  },
  logoutPicker: {
    title: "清除已保存的 API Key（/logout）",
    subtitle: (origin, projectId) => `服务端 ${origin}  Project ${projectId}  仅清除所选的一项凭证`,
    placeholder: "筛选已保存凭证……",
    providerBadge: "分组密钥",
    modelBadge: "单独密钥",
    providerDetail: (origin, endpoint, rowCount) =>
      `服务端 ${origin}  端点：${endpoint}  共 ${rowCount} 个模型继承此密钥`,
    modelDetail: (origin, endpoint, fallbackNote) =>
      `服务端 ${origin}  端点：${endpoint}  ${fallbackNote}`,
    modelFallbackProvider: "清除后将回退到可达的分组密钥。",
    modelFallbackNone: "仅清除该模型自身的密钥。",
    affectedProviderNote: (rowCount) =>
      `仅清除该分组密钥（影响 ${rowCount} 个继承模型，模型单独密钥不受影响）。`,
    affectedModelNote: "仅清除该模型单独密钥，其他模型与分组密钥不受影响。",
  },
  defaultPicker: {
    title: "选择 Project 默认模型（/default）",
    subtitle: (origin, projectId, unavailableCount) =>
      unavailableCount > 0
        ? `服务端 ${origin}  Project ${projectId}  （已隐藏 ${unavailableCount} 个未配置密钥的模型，请先 /login）`
        : `服务端 ${origin}  Project ${projectId}`,
    placeholder: "筛选可用模型……",
    detail: (endpoint, keyStatus) => `端点：${endpoint}  鉴权：${keyStatus}`,
  },
  notices: {
    approvalInProgress: "请先处理当前待确认的工具调用，再修改模型配置。",
    savedLogin: (modelLabel, scope) => `已保存 ${modelLabel}（${scope}）。`,
    savedDefault: (modelLabel) => `已将 Project 默认模型设为 ${modelLabel}。`,
    alreadyDefault: (modelLabel) => `${modelLabel} 已经是当前 Project 的默认模型。`,
    targetAlreadyReady: (modelLabel) => `${modelLabel} 已配置就绪。`,
    targetNotAddable: (modelLabel, providerLabel) =>
      `${providerLabel} 仅支持内置目录模型，无法直接添加 ${modelLabel}。请运行 /login 并选择「自定义 OpenAI 兼容端点」。`,
    logoutNoneSaved: (hasEnvFallback) =>
      hasEnvFallback
        ? "当前 Project 没有可清除的已保存 API Key。服务端环境变量中的密钥不受影响。"
        : "当前 Project 没有已保存的 API Key 可清除。",
    logoutCleared: (scopeLabel) => `已清除 ${scopeLabel} 的 API Key。`,
    logoutAlreadyGone: (scopeLabel) => `未执行修改：服务端已不存在 ${scopeLabel}。`,
    defaultNoneUsable: "当前 Project 还没有可用的已配置模型。请先运行 /login。",
    defaultTargetUnavailable: (modelLabel) =>
      `${modelLabel} 尚未配置可用凭证。请先运行 /login 完成配置。`,
    concurrentHostConflict: (groupName) =>
      `已中止保存：服务端上的分组「${groupName}」已被修改为其他端点。请换一个新分组名重试。`,
    defaultOfferFailed: (detail) => `模型凭证已保存，但更新 Project 默认模型失败：${detail}`,
    errorUnauthorized: "服务端鉴权失败（401）。请检查 CLI Token 或重新登录。",
    errorForbiddenOwner: "只有 Project 所有者才能修改模型配置或凭证。",
    errorNetwork: (origin) => `无法连接服务端 ${origin}。请确认服务端正在运行。`,
    errorGeneric: (detail) => `模型配置失败：${detail}`,
  },
};

/** Resolve localized copy for the TUI model setup wizard. */
export function getModelSetupCopy(locale: ScreenLocale): ModelSetupCopy {
  return locale === "zh" ? ZH_COPY : EN_COPY;
}
