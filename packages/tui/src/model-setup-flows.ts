/**
 * Interactive step-by-step wizard flows for `/login`, `/logout`, and `/default` over the TUI
 * `openPicker` and `promptInput` overlays.
 *
 * Invariants held across every flow:
 * - Displays server origin, target scope, and target endpoint before prompting for any secret.
 * - Requires explicit confirmation before any write request.
 * - Never prints, echoes, stores in local history, or surfaces raw secrets in notices or errors.
 * - Never sends a secret to a different host (model-own endpoints stay model-scoped; `custom`
 *   endpoints stay model-scoped; existing groups on another origin are never overwritten).
 * - Checks `isCurrent()` and `!screen.hasActiveApproval()` before/after every overlay and before
 *   every HTTP write.
 * - Makes zero unprompted external calls (talks only to the live server's project models routes).
 */
import { groupKeyReaches, sameClientType, sameEndpoint } from "@prismshadow/penguin-core";
import type {
  ModelInfo,
  ModelRefDto,
  ModelsResponse,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import type { ServerClient } from "@prismshadow/penguin-server/cli";
import { catalogEntryFor, unaddableModel } from "@prismshadow/penguin-server/model-catalog";
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import {
  buildMergedModelsUpdate,
  catalogGroupConnection,
  catalogMissingGroupPatch,
  checkNewModelAllowed,
  collectProviderCandidates,
  CUSTOM_PROTOCOL_CHOICES,
  describeModelKeyStatus,
  extractUrlCredentialParts,
  fetchProjectModels,
  formatSafeSetupError,
  formatScopeLabel,
  formatServerOrigin,
  formatSetupModelLabel,
  isDraftKeyless,
  isLoopbackHttpUrl,
  isModelChatUsable,
  isValidHttpUrl,
  LOCAL_OLLAMA_BASE_URL,
  LOCAL_OLLAMA_GROUP,
  LOCAL_OLLAMA_PLACEHOLDER_KEY,
  modelAuthBadge,
  providerDisplayName,
  providerInfo,
  redactSecrets,
  resolveCredentialScopeForRow,
  resolveModelEndpoint,
  resolveProviderEndpoint,
  sameModelRef,
  sameResolvedEndpoint,
  saveDefaultModel,
  saveProjectModels,
  saveProviderConnection,
  suggestGroupNameFromUrl,
  targetScopeMatchesFresh,
  validateCustomGroupName,
  validateEndpointUrl,
  validateModelId,
  type CredentialScopeKind,
  type CustomProtocolChoice,
  type ProviderCandidate,
} from "./model-setup-api.js";
import { getModelSetupCopy, type ModelSetupCopy } from "./model-setup-copy.js";
import type {
  NoticeTone,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  ScreenLocale,
} from "./screen/types.js";

let noticeSequence = 0;

function nextNoticeId(): string {
  noticeSequence += 1;
  return `model-setup-notice-${noticeSequence}`;
}

/** Shared context passed through wizard steps within one `runModelSetup` invocation. */
export interface WizardContext {
  readonly screen: PenguinTuiScreen;
  readonly client: ServerClient;
  readonly projectId: string;
  readonly locale: ScreenLocale;
  readonly copy: ModelSetupCopy;
  readonly origin: string;
  readonly isCurrent: () => boolean;
  readonly secrets: string[];
  canContinue(): boolean;
  registerSecret(secret: string): void;
  clearSecrets(): void;
  emitNotice(text: string, tone: NoticeTone): void;
  emitError(err: unknown): void;
  pick<T>(options: PickerOptions<T>): Promise<PickerItem<T> | null>;
  prompt(options: {
    readonly title: string;
    readonly subtitle?: string;
    readonly placeholder?: string;
    readonly initialValue?: string;
    readonly secret?: boolean;
    readonly allowEmpty?: boolean;
  }): Promise<string | null>;
}

/** Creates an isolated wizard context with secret tracking and cancellation/approval guards. */
export function createWizardContext(opts: {
  readonly screen: PenguinTuiScreen;
  readonly client: ServerClient;
  readonly projectId: string;
  readonly locale: ScreenLocale;
  readonly isCurrent: () => boolean;
}): WizardContext {
  const copy = getModelSetupCopy(opts.locale);
  const origin = formatServerOrigin(opts.client, copy);
  const secrets: string[] = [];

  const canContinue = (): boolean => opts.isCurrent() && !opts.screen.hasActiveApproval();

  const registerSecret = (secret: string): void => {
    if (secret.length > 0 && !secrets.includes(secret)) {
      secrets.push(secret);
    }
  };

  const clearSecrets = (): void => {
    secrets.length = 0;
  };

  const emitNotice = (text: string, tone: NoticeTone): void => {
    if (!opts.isCurrent()) return;
    opts.screen.upsertItem({
      id: nextNoticeId(),
      kind: "notice",
      text: redactSecrets(text, secrets),
      tone,
    });
  };

  const emitError = (err: unknown): void => {
    emitNotice(formatSafeSetupError(err, secrets, origin, copy), "error");
  };

  const pick = async <T>(options: PickerOptions<T>): Promise<PickerItem<T> | null> => {
    if (!canContinue()) return null;
    const picked = await opts.screen.openPicker(options);
    if (!canContinue()) return null;
    return picked;
  };

  const prompt: WizardContext["prompt"] = async (options) => {
    if (!canContinue()) return null;
    const value = await opts.screen.promptInput({
      title: options.title,
      ...(options.subtitle !== undefined ? { subtitle: options.subtitle } : {}),
      ...(options.placeholder !== undefined ? { placeholder: options.placeholder } : {}),
      ...(options.initialValue !== undefined ? { initialValue: options.initialValue } : {}),
      ...(options.secret !== undefined ? { secret: options.secret } : {}),
      ...(options.allowEmpty !== undefined ? { allowEmpty: options.allowEmpty } : {}),
    });
    if (options.secret && value !== null && value.length > 0) {
      registerSecret(value);
    }
    if (!canContinue()) return null;
    return value;
  };

  return {
    screen: opts.screen,
    client: opts.client,
    projectId: opts.projectId,
    locale: opts.locale,
    copy,
    origin,
    isCurrent: opts.isCurrent,
    secrets,
    canContinue,
    registerSecret,
    clearSecrets,
    emitNotice,
    emitError,
    pick,
    prompt,
  };
}

// ---------------------------------------------------------------------------
// Shared interactive prompts and confirmations
// ---------------------------------------------------------------------------

async function promptApiKey(
  ctx: WizardContext,
  opts: {
    readonly label: string;
    readonly scopeLabel: string;
    readonly endpoint: string;
    readonly allowEmpty: boolean;
    readonly placeholderMode: "required" | "optional" | "keep";
  },
): Promise<string | null> {
  const { copy } = ctx;
  const placeholder =
    opts.placeholderMode === "keep"
      ? copy.prompts.apiKeyKeepPlaceholder
      : opts.placeholderMode === "optional"
        ? copy.prompts.apiKeyOptionalPlaceholder
        : copy.prompts.apiKeyPlaceholder;
  const contextLine = copy.secretContextLine(ctx.origin, opts.scopeLabel, opts.endpoint);
  let errorText: string | undefined;

  for (;;) {
    const raw = await ctx.prompt({
      title: copy.prompts.apiKeyTitle(opts.label),
      subtitle: errorText ? `${errorText}  ${contextLine}` : contextLine,
      placeholder,
      secret: true,
      allowEmpty: opts.allowEmpty,
    });
    if (raw === null) return null;
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      if (opts.allowEmpty) return "";
      errorText = copy.prompts.apiKeyRequiredError;
      continue;
    }
    ctx.registerSecret(trimmed);
    return trimmed;
  }
}

function unsafeEndpointUrlError(copy: ModelSetupCopy): string {
  return copy.locale === "zh"
    ? "Base URL 不能包含凭证、查询参数、片段标识或控制字符。"
    : "Base URL cannot include credentials, query parameters, fragments, or control characters.";
}

function existingModelIdError(
  modelId: string,
  providerLabel: string,
  copy: ModelSetupCopy,
): string {
  return copy.locale === "zh"
    ? `${providerLabel} 中已存在模型「${modelId}」。请输入新模型 ID，或直接配置已有模型。`
    : `Model "${modelId}" already exists in ${providerLabel}. Enter a new model ID or configure the existing model directly.`;
}

async function promptEndpointUrl(
  ctx: WizardContext,
  opts: { readonly ollama: boolean; readonly initialValue?: string },
): Promise<string | null> {
  const { copy } = ctx;
  const baseSubtitle = opts.ollama
    ? copy.prompts.ollamaUrlSubtitle(ctx.origin)
    : copy.prompts.baseUrlSubtitle(ctx.origin);
  let current =
    opts.initialValue &&
    (opts.ollama ? isLoopbackHttpUrl(opts.initialValue) : isValidHttpUrl(opts.initialValue))
      ? opts.initialValue.trim()
      : opts.ollama
        ? LOCAL_OLLAMA_BASE_URL
        : "";
  let errorText: string | undefined;

  for (;;) {
    const raw = await ctx.prompt({
      title: opts.ollama ? copy.prompts.ollamaUrlTitle : copy.prompts.baseUrlTitle,
      subtitle: errorText ? `${errorText}  ${baseSubtitle}` : baseSubtitle,
      placeholder: opts.ollama ? LOCAL_OLLAMA_BASE_URL : copy.prompts.baseUrlPlaceholder,
      ...(current ? { initialValue: current } : {}),
      secret: false,
      allowEmpty: false,
    });
    if (raw === null) return null;
    const checked = validateEndpointUrl(raw);
    if (!checked.ok) {
      if (checked.reason === "unsafe_url") {
        for (const part of extractUrlCredentialParts(raw)) {
          ctx.registerSecret(part);
        }
        errorText = unsafeEndpointUrlError(copy);
      } else {
        errorText = opts.ollama
          ? copy.prompts.ollamaUrlLoopbackError
          : copy.prompts.baseUrlInvalidError;
      }
      // Clear invalid input so rejected or credential-bearing URLs are never re-displayed.
      current = "";
      continue;
    }
    if (opts.ollama && !isLoopbackHttpUrl(checked.url)) {
      current = "";
      errorText = copy.prompts.ollamaUrlLoopbackError;
      continue;
    }
    return checked.url;
  }
}

async function promptCustomGroup(
  ctx: WizardContext,
  models: ModelsResponse,
  baseUrl: string,
): Promise<{ readonly groupName: string; readonly scope: CredentialScopeKind } | null> {
  const { copy } = ctx;
  const baseSubtitle = copy.prompts.groupNameSubtitle(baseUrl);
  let current = suggestGroupNameFromUrl(baseUrl, models);
  let errorText: string | undefined;

  for (;;) {
    const raw = await ctx.prompt({
      title: copy.prompts.groupNameTitle,
      subtitle: errorText ? `${errorText}  ${baseSubtitle}` : baseSubtitle,
      placeholder: copy.prompts.groupNamePlaceholder,
      initialValue: current,
      secret: false,
      allowEmpty: false,
    });
    if (raw === null) return null;
    current = raw.trim();
    const check = validateCustomGroupName(current, models, baseUrl);
    if (check.ok) {
      return { groupName: check.groupName, scope: check.scope };
    }
    switch (check.reason) {
      case "invalid":
        errorText = copy.prompts.groupNameInvalidError;
        break;
      case "builtin":
        errorText = copy.prompts.groupNameBuiltinError(check.groupName);
        break;
      case "origin_conflict":
        errorText = copy.prompts.groupNameConflictError(check.groupName, check.existingUrl);
        break;
    }
  }
}

async function pickProtocol(
  ctx: WizardContext,
  baseUrl: string,
): Promise<CustomProtocolChoice | null> {
  const { copy } = ctx;
  const items: PickerItem<CustomProtocolChoice>[] = CUSTOM_PROTOCOL_CHOICES.map((id) => ({
    id,
    label: id,
    value: id,
    description: copy.protocolPicker.descriptions[id] ?? id,
  }));
  const picked = await ctx.pick({
    title: copy.protocolPicker.title,
    subtitle: copy.protocolPicker.subtitle(baseUrl),
    items,
    initialSelectedId: "openai-chat",
    searchable: false,
  });
  return picked?.value ?? null;
}

async function promptModelId(
  ctx: WizardContext,
  opts: {
    readonly providerId: string;
    readonly providerLabel: string;
    readonly endpoint: string;
    readonly effectiveClientType: string | undefined;
    readonly existingModelIds: ReadonlySet<string>;
    readonly isOllama?: boolean;
    readonly disallowExisting?: boolean;
  },
): Promise<string | null> {
  const { copy } = ctx;
  const baseSubtitle = copy.prompts.modelIdSubtitle(opts.endpoint);
  let current = "";
  let errorText: string | undefined;

  for (;;) {
    const raw = await ctx.prompt({
      title: copy.prompts.modelIdTitle(opts.providerLabel),
      subtitle: errorText ? `${errorText}  ${baseSubtitle}` : baseSubtitle,
      placeholder: opts.isOllama
        ? copy.prompts.ollamaModelPlaceholder
        : copy.prompts.modelIdPlaceholder,
      ...(current ? { initialValue: current } : {}),
      secret: false,
      allowEmpty: false,
    });
    if (raw === null) return null;
    current = raw.trim();
    const parsed = validateModelId(current);
    if (!parsed.ok) {
      errorText =
        parsed.reason === "empty"
          ? copy.prompts.modelIdEmptyError
          : parsed.reason === "too_long"
            ? copy.prompts.modelIdTooLongError
            : copy.prompts.modelIdControlCharsError;
      continue;
    }
    if (opts.existingModelIds.has(parsed.modelId)) {
      if (opts.disallowExisting) {
        errorText = existingModelIdError(parsed.modelId, opts.providerLabel, copy);
        continue;
      }
      return parsed.modelId;
    }
    const allowed = checkNewModelAllowed(opts.providerId, parsed.modelId, opts.effectiveClientType);
    if (allowed === "unaddable") {
      errorText = copy.prompts.modelIdUnaddableError(opts.providerLabel);
      continue;
    }
    if (allowed === "unroutable") {
      errorText = copy.prompts.modelIdUnroutableError(parsed.modelId);
      continue;
    }
    return parsed.modelId;
  }
}

async function confirmSave(
  ctx: WizardContext,
  opts: {
    readonly scopeLabel: string;
    readonly endpoint: string;
    readonly modelLabel: string;
    readonly credentialSummary: string;
  },
): Promise<boolean> {
  const { copy } = ctx;
  const picked = await ctx.pick<boolean>({
    title: copy.confirm.saveTitle,
    subtitle: copy.confirm.summaryLine(ctx.origin, opts.scopeLabel, opts.endpoint),
    searchable: false,
    initialSelectedId: "confirm",
    items: [
      {
        id: "confirm",
        label: copy.confirm.saveLabel,
        value: true,
        detail: copy.confirm.saveDetail(opts.modelLabel, opts.credentialSummary),
      },
      {
        id: "cancel",
        label: copy.confirm.cancelLabel,
        value: false,
      },
    ],
  });
  return picked?.value === true;
}

async function confirmLogout(
  ctx: WizardContext,
  opts: {
    readonly scopeLabel: string;
    readonly endpoint: string;
    readonly masked: string;
    readonly affectedNote: string;
  },
): Promise<boolean> {
  const { copy } = ctx;
  const picked = await ctx.pick<boolean>({
    title: copy.confirm.logoutTitle,
    subtitle: copy.confirm.summaryLine(ctx.origin, opts.scopeLabel, opts.endpoint),
    searchable: false,
    // Default to Cancel so an accidental Enter cannot remove a saved credential.
    initialSelectedId: "cancel",
    items: [
      {
        id: "cancel",
        label: copy.confirm.logoutCancelLabel,
        value: false,
      },
      {
        id: "confirm",
        label: copy.confirm.logoutConfirmLabel(opts.scopeLabel),
        value: true,
        detail: copy.confirm.logoutDetail(opts.masked, opts.affectedNote),
      },
    ],
  });
  return picked?.value === true;
}

async function confirmDefaultChange(
  ctx: WizardContext,
  opts: {
    readonly scopeLabel: string;
    readonly endpoint: string;
    readonly currentDefault: string | undefined;
    readonly nextDefault: string;
  },
): Promise<boolean> {
  const { copy } = ctx;
  const picked = await ctx.pick<boolean>({
    title: copy.confirm.defaultTitle,
    subtitle: copy.confirm.summaryLine(ctx.origin, opts.scopeLabel, opts.endpoint),
    searchable: false,
    initialSelectedId: "confirm",
    items: [
      {
        id: "confirm",
        label: copy.confirm.defaultConfirmLabel(opts.nextDefault),
        value: true,
        detail: copy.confirm.defaultDetail(opts.currentDefault, opts.nextDefault),
      },
      {
        id: "cancel",
        label: copy.confirm.cancelLabel,
        value: false,
      },
    ],
  });
  return picked?.value === true;
}

/**
 * Offers to update the Project default model via the narrow `PUT /models/default` route whenever
 * the chosen model is chat-eligible, ready, and not already the default.
 */
async function offerSetProjectDefault(
  ctx: WizardContext,
  latestModels: ModelsResponse,
  chosen: ModelRefDto,
): Promise<void> {
  if (!ctx.canContinue()) return;
  if (sameModelRef(latestModels.defaultModel, chosen)) return;
  const chosenRow = latestModels.models.find(
    (m) => m.provider === chosen.provider && m.modelId === chosen.modelId,
  );
  if (chosenRow?.chatEligible === false) return;
  if (modelReadiness(latestModels, chosen).kind !== "ready") return;

  const { copy } = ctx;
  const chosenLabel = formatSetupModelLabel(chosen);
  const currentDefault = latestModels.defaultModel
    ? formatSetupModelLabel(latestModels.defaultModel)
    : undefined;
  const picked = await ctx.pick<boolean>({
    title: copy.offerDefault.title,
    subtitle: copy.offerDefault.subtitle(ctx.origin, ctx.projectId),
    searchable: false,
    initialSelectedId: "set",
    items: [
      {
        id: "set",
        label: copy.offerDefault.setLabel(chosenLabel),
        value: true,
        detail: copy.offerDefault.setDetail(currentDefault),
      },
      {
        id: "keep",
        label: copy.offerDefault.keepLabel,
        value: false,
        detail: copy.offerDefault.keepDetail(currentDefault),
      },
    ],
  });
  if (picked?.value !== true || !ctx.canContinue()) return;
  try {
    await saveDefaultModel(ctx.client, ctx.projectId, chosen);
    ctx.emitNotice(copy.notices.savedDefault(chosenLabel), "success");
  } catch (err) {
    const safeDetail = formatSafeSetupError(err, ctx.secrets, ctx.origin, copy);
    ctx.emitNotice(copy.notices.defaultOfferFailed(safeDetail), "warning");
  }
}

// ---------------------------------------------------------------------------
// Reload-and-merge helper for whole-table PUT /models
// ---------------------------------------------------------------------------

async function reloadAndSaveModelTable(
  ctx: WizardContext,
  opts: {
    readonly provider: string;
    readonly modelId: string;
    readonly mode: "create" | "update";
    /** `null` = expected group baseUrl absent; string = expected group endpoint; `undefined` = skip check. */
    readonly expectedGroupBaseUrl?: string | null;
    readonly requireExistingGroupKey?: boolean;
    readonly disallowExistingGroupKey?: boolean;
    readonly requireGroupKeyReachesUrl?: string;
    readonly rowPatch?: {
      readonly apiKey?: string;
      readonly baseUrl?: string;
      readonly clientType?: string;
      readonly contextWindow?: number;
      readonly vision?: boolean;
    };
    readonly providerPatch?: ProviderConnectionUpdate;
  },
): Promise<ModelsResponse | null> {
  if (!ctx.canContinue()) return null;
  const fresh = await fetchProjectModels(ctx.client, ctx.projectId);
  if (!ctx.canContinue()) return null;

  const conflictLabel =
    opts.providerPatch === undefined
      ? formatSetupModelLabel({ provider: opts.provider, modelId: opts.modelId })
      : opts.provider;
  const abortConflict = (): null => {
    ctx.emitNotice(ctx.copy.notices.concurrentHostConflict(conflictLabel), "error");
    return null;
  };

  const rowExists = fresh.models.some(
    (m) => m.provider === opts.provider && m.modelId === opts.modelId,
  );
  if ((opts.mode === "create" && rowExists) || (opts.mode === "update" && !rowExists)) {
    return abortConflict();
  }

  const freshGroup = fresh.providers[opts.provider];
  if (opts.expectedGroupBaseUrl !== undefined) {
    if (opts.expectedGroupBaseUrl === null) {
      if (freshGroup?.baseUrl !== undefined) {
        return abortConflict();
      }
    } else if (
      !freshGroup?.baseUrl ||
      !sameResolvedEndpoint(freshGroup.baseUrl, opts.expectedGroupBaseUrl)
    ) {
      return abortConflict();
    }
  }
  if (opts.requireExistingGroupKey && !freshGroup?.apiKeyMasked) {
    return abortConflict();
  }
  if (opts.disallowExistingGroupKey && freshGroup?.apiKeyMasked) {
    return abortConflict();
  }
  if (
    opts.requireGroupKeyReachesUrl !== undefined &&
    (!freshGroup?.apiKeyMasked ||
      !groupKeyReaches(opts.requireGroupKeyReachesUrl, freshGroup.baseUrl))
  ) {
    return abortConflict();
  }

  const body = buildMergedModelsUpdate(fresh, {
    kind: "upsert-model",
    mode: opts.mode,
    provider: opts.provider,
    modelId: opts.modelId,
    ...(opts.rowPatch !== undefined ? { rowPatch: opts.rowPatch } : {}),
    ...(opts.providerPatch !== undefined ? { providerPatch: opts.providerPatch } : {}),
  });
  if (body === null) {
    return abortConflict();
  }
  if (!ctx.canContinue()) return null;
  return await saveProjectModels(ctx.client, ctx.projectId, body);
}

// ---------------------------------------------------------------------------
// /login flows: target model, local Ollama, custom endpoint, built-in/existing provider
// ---------------------------------------------------------------------------

/** Handles `/login` when a specific `(provider, modelId)` target is supplied (e.g. missing key). */
export async function runLoginTargetFlow(
  ctx: WizardContext,
  models: ModelsResponse,
  target: ModelRefDto,
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const row = models.models.find(
    (m) => m.provider === target.provider && m.modelId === target.modelId,
  );
  const modelLabel = formatSetupModelLabel(target);

  if (row !== undefined) {
    const scope = resolveCredentialScopeForRow(models, row, copy);
    const scopeLabel = formatScopeLabel(ctx.projectId, scope, copy);
    const readiness = modelReadiness(models, target);
    const keyless = isDraftKeyless(
      {
        provider: row.provider,
        modelId: row.modelId,
        clientType: row.clientType,
        baseUrl: row.credential?.baseUrl,
      },
      models.providers[row.provider],
    );

    let apiKey: string | undefined;
    if (readiness.kind === "no_key") {
      const entered = await promptApiKey(ctx, {
        label: scope.kind === "provider" ? providerDisplayName(target.provider) : modelLabel,
        scopeLabel,
        endpoint: scope.endpoint,
        allowEmpty: false,
        placeholderMode: "required",
      });
      if (entered === null) return null;
      apiKey = entered;
    } else {
      const statusText = describeModelKeyStatus(models, row, copy);
      const choice = await ctx.pick<"keep" | "replace">({
        title: copy.credentialAction.title(modelLabel),
        subtitle: copy.credentialAction.subtitle(statusText, scope.endpoint),
        searchable: false,
        initialSelectedId: "keep",
        items: [
          {
            id: "keep",
            label: keyless ? copy.credentialAction.keylessLabel : copy.credentialAction.keepLabel,
            value: "keep",
            detail: keyless
              ? copy.credentialAction.keylessDetail(scope.endpoint)
              : copy.credentialAction.keepDetail(statusText),
          },
          {
            id: "replace",
            label: keyless
              ? copy.credentialAction.enterOptionalLabel
              : copy.credentialAction.replaceLabel,
            value: "replace",
            detail: keyless
              ? copy.credentialAction.enterOptionalDetail(scopeLabel)
              : copy.credentialAction.replaceDetail(scopeLabel),
          },
        ],
      });
      if (choice === null) return null;
      if (choice.value === "keep") {
        await offerSetProjectDefault(ctx, models, target);
        ctx.emitNotice(copy.notices.targetAlreadyReady(modelLabel), "info");
        return { provider: target.provider, modelId: target.modelId };
      }
      const entered = await promptApiKey(ctx, {
        label: scope.kind === "provider" ? providerDisplayName(target.provider) : modelLabel,
        scopeLabel,
        endpoint: scope.endpoint,
        allowEmpty: false,
        placeholderMode: "required",
      });
      if (entered === null) return null;
      apiKey = entered;
    }

    const confirmed = await confirmSave(ctx, {
      scopeLabel,
      endpoint: scope.endpoint,
      modelLabel,
      credentialSummary: copy.confirm.credentialNewHidden,
    });
    if (!confirmed || !ctx.canContinue()) return null;

    // Re-read fresh server state right before writing confirmed credentials and re-verify
    // that the target row still exists with the exact same scope and effective endpoint.
    const fresh = await fetchProjectModels(ctx.client, ctx.projectId);
    if (!ctx.canContinue()) return null;
    if (!targetScopeMatchesFresh(models, fresh, target, scope, copy)) {
      ctx.emitNotice(
        copy.notices.concurrentHostConflict(scope.kind === "model" ? modelLabel : target.provider),
        "error",
      );
      return null;
    }

    let updated: ModelsResponse | null;
    if (scope.kind === "provider") {
      // Narrow endpoint: touches ONLY `[providers.<id>].api_key`, leaving every row untouched.
      updated = await saveProviderConnection(ctx.client, ctx.projectId, target.provider, {
        apiKey,
      });
    } else {
      // Model-scoped key: merge directly onto the verified fresh table without a second GET.
      const body = buildMergedModelsUpdate(fresh, {
        kind: "upsert-model",
        mode: "update",
        provider: target.provider,
        modelId: target.modelId,
        rowPatch: { apiKey },
      });
      if (body === null) {
        ctx.emitNotice(copy.notices.concurrentHostConflict(modelLabel), "error");
        return null;
      }
      if (!ctx.canContinue()) return null;
      updated = await saveProjectModels(ctx.client, ctx.projectId, body);
    }
    if (updated === null) return null;
    ctx.emitNotice(copy.notices.savedLogin(modelLabel, scopeLabel), "success");
    await offerSetProjectDefault(ctx, updated, target);
    return { provider: target.provider, modelId: target.modelId };
  }

  // Target is not currently present in models.models.
  const providerLabel = providerDisplayName(target.provider);
  if (unaddableModel(target.provider, target.modelId)) {
    ctx.emitNotice(copy.notices.targetNotAddable(modelLabel, providerLabel), "warning");
    return null;
  }

  return await addModelToProviderFlow(ctx, models, target.provider, target.modelId);
}

/** Adds a missing catalog preset or custom model ID to a provider group safely. */
async function addModelToProviderFlow(
  ctx: WizardContext,
  models: ModelsResponse,
  providerId: string,
  modelId: string,
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const providerLabel = providerDisplayName(providerId);
  const modelLabel = formatSetupModelLabel({ provider: providerId, modelId });
  const existingGroup = models.providers[providerId];
  const cat = catalogEntryFor(providerId, modelId);

  // Adding a non-catalog custom model under `custom` or a user group with no baseUrl needs
  // explicit endpoint + protocol so the model can actually run.
  const needsOwnEndpoint =
    cat === undefined &&
    (providerId === "custom" ||
      (providerInfo(providerId) === undefined && !existingGroup?.baseUrl));

  if (needsOwnEndpoint) {
    const baseUrl = await promptEndpointUrl(ctx, {
      ollama: false,
      ...(existingGroup?.baseUrl ? { initialValue: existingGroup.baseUrl } : {}),
    });
    if (baseUrl === null) return null;
    const clientType = await pickProtocol(ctx, baseUrl);
    if (clientType === null) return null;
    const groupCheck = validateCustomGroupName(providerId, models, baseUrl);
    const scope: CredentialScopeKind =
      providerId === "custom" || !groupCheck.ok ? "model" : groupCheck.scope;
    return await finishEndpointModelSetup(ctx, models, {
      providerId,
      modelId,
      baseUrl,
      clientType,
      scope,
    });
  }

  // Built-in provider (catalog preset or addable gateway / vLLM) or user group with an endpoint.
  const hasExistingRows = models.models.some((m) => m.provider === providerId);
  const missingGroupPatch = catalogMissingGroupPatch(providerId, existingGroup, hasExistingRows);
  const effectiveGroup = {
    ...(existingGroup ?? {}),
    ...(missingGroupPatch.baseUrl ? { baseUrl: missingGroupPatch.baseUrl } : {}),
    ...(missingGroupPatch.clientType ? { clientType: missingGroupPatch.clientType } : {}),
  };
  const catalogConn = catalogGroupConnection(providerId);
  const desiredCatalogBaseUrl =
    cat?.baseUrl ?? (cat !== undefined ? catalogConn?.base_url : undefined);
  const catOwnBaseUrl =
    desiredCatalogBaseUrl &&
    (!effectiveGroup.baseUrl || !sameEndpoint(desiredCatalogBaseUrl, effectiveGroup.baseUrl))
      ? desiredCatalogBaseUrl
      : undefined;
  const scopeKind: CredentialScopeKind =
    catOwnBaseUrl !== undefined && !groupKeyReaches(catOwnBaseUrl, effectiveGroup.baseUrl)
      ? "model"
      : "provider";
  const endpoint = resolveModelEndpoint(
    {
      provider: providerId,
      modelId,
      clientType: cat?.clientType,
      baseUrl: catOwnBaseUrl,
    },
    effectiveGroup,
    copy,
  );
  const scopeLabel = formatScopeLabel(
    ctx.projectId,
    { kind: scopeKind, provider: providerId, modelId },
    copy,
  );
  const keyless = isDraftKeyless(
    {
      provider: providerId,
      modelId,
      clientType: cat?.clientType,
      baseUrl: catOwnBaseUrl,
    },
    effectiveGroup,
  );
  const groupAlreadyKeyed = scopeKind === "provider" && Boolean(existingGroup?.apiKeyMasked);

  let newApiKey: string | undefined;
  let credentialSummary: string;
  if (keyless) {
    const choice = await ctx.pick<"keyless" | "key">({
      title: copy.credentialAction.title(modelLabel),
      subtitle: copy.credentialAction.subtitle(copy.authBadge("keyless"), endpoint),
      searchable: false,
      initialSelectedId: "keyless",
      items: [
        {
          id: "keyless",
          label: copy.credentialAction.keylessLabel,
          value: "keyless",
          detail: copy.credentialAction.keylessDetail(endpoint),
        },
        {
          id: "key",
          label: copy.credentialAction.enterOptionalLabel,
          value: "key",
          detail: copy.credentialAction.enterOptionalDetail(scopeLabel),
        },
      ],
    });
    if (choice === null) return null;
    if (choice.value === "key") {
      const entered = await promptApiKey(ctx, {
        label: scopeKind === "provider" ? providerLabel : modelLabel,
        scopeLabel,
        endpoint,
        allowEmpty: true,
        placeholderMode: "optional",
      });
      if (entered === null) return null;
      if (entered.length > 0) newApiKey = entered;
    }
    credentialSummary = newApiKey
      ? copy.confirm.credentialNewHidden
      : copy.confirm.credentialKeyless;
  } else if (groupAlreadyKeyed) {
    const statusText = `${copy.authBadge("provider")} (${existingGroup!.apiKeyMasked})`;
    const choice = await ctx.pick<"keep" | "replace">({
      title: copy.credentialAction.title(modelLabel),
      subtitle: copy.credentialAction.subtitle(statusText, endpoint),
      searchable: false,
      initialSelectedId: "keep",
      items: [
        {
          id: "keep",
          label: copy.credentialAction.keepLabel,
          value: "keep",
          detail: copy.credentialAction.keepDetail(statusText),
        },
        {
          id: "replace",
          label: copy.credentialAction.replaceLabel,
          value: "replace",
          detail: copy.credentialAction.replaceDetail(scopeLabel),
        },
      ],
    });
    if (choice === null) return null;
    if (choice.value === "replace") {
      const entered = await promptApiKey(ctx, {
        label: providerLabel,
        scopeLabel,
        endpoint,
        allowEmpty: false,
        placeholderMode: "required",
      });
      if (entered === null) return null;
      newApiKey = entered;
    }
    credentialSummary = newApiKey
      ? copy.confirm.credentialNewHidden
      : copy.confirm.credentialKeepExisting(existingGroup?.apiKeyMasked);
  } else {
    const entered = await promptApiKey(ctx, {
      label: scopeKind === "provider" ? providerLabel : modelLabel,
      scopeLabel,
      endpoint,
      allowEmpty: false,
      placeholderMode: "required",
    });
    if (entered === null) return null;
    newApiKey = entered;
    credentialSummary = copy.confirm.credentialNewHidden;
  }

  const confirmed = await confirmSave(ctx, {
    scopeLabel,
    endpoint,
    modelLabel,
    credentialSummary,
  });
  if (!confirmed || !ctx.canContinue()) return null;

  const providerPatch: ProviderConnectionUpdate =
    scopeKind === "provider"
      ? {
          ...missingGroupPatch,
          ...(newApiKey ? { apiKey: newApiKey } : {}),
        }
      : {};
  const updated = await reloadAndSaveModelTable(ctx, {
    provider: providerId,
    modelId,
    mode: "create",
    ...(scopeKind === "provider"
      ? {
          expectedGroupBaseUrl: existingGroup?.baseUrl ?? null,
          ...(groupAlreadyKeyed && !newApiKey ? { requireExistingGroupKey: true } : {}),
        }
      : {
          rowPatch: {
            ...(catOwnBaseUrl ? { baseUrl: catOwnBaseUrl } : {}),
            ...(newApiKey ? { apiKey: newApiKey } : {}),
          },
        }),
    ...(Object.keys(providerPatch).length > 0 ? { providerPatch } : {}),
  });
  if (updated === null) return null;
  ctx.emitNotice(copy.notices.savedLogin(modelLabel, scopeLabel), "success");
  await offerSetProjectDefault(ctx, updated, { provider: providerId, modelId });
  return { provider: providerId, modelId };
}

/** Shared finalization for custom OpenAI-compatible endpoints (origin + scope + key + confirm + save). */
async function finishEndpointModelSetup(
  ctx: WizardContext,
  models: ModelsResponse,
  opts: {
    readonly providerId: string;
    readonly modelId: string;
    readonly baseUrl: string;
    readonly clientType: CustomProtocolChoice;
    readonly scope: CredentialScopeKind;
  },
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const modelLabel = formatSetupModelLabel({ provider: opts.providerId, modelId: opts.modelId });
  const scopeLabel = formatScopeLabel(
    ctx.projectId,
    { kind: opts.scope, provider: opts.providerId, modelId: opts.modelId },
    copy,
  );
  const endpointLabel = `${opts.baseUrl} (${opts.clientType})`;
  const keyless = isDraftKeyless(
    {
      provider: opts.providerId,
      modelId: opts.modelId,
      clientType: opts.clientType,
      baseUrl: opts.baseUrl,
    },
    undefined,
  );
  const existingGroup = models.providers[opts.providerId];
  // Never silently reuse a stored group key unless the group's baseUrl is bound to this endpoint/origin.
  const existingSameOriginGroup =
    existingGroup?.apiKeyMasked !== undefined &&
    Boolean(existingGroup.baseUrl) &&
    (opts.scope === "provider"
      ? sameResolvedEndpoint(existingGroup.baseUrl, opts.baseUrl)
      : groupKeyReaches(opts.baseUrl, existingGroup.baseUrl))
      ? existingGroup
      : undefined;

  const entered = await promptApiKey(ctx, {
    label: opts.scope === "provider" ? providerDisplayName(opts.providerId) : modelLabel,
    scopeLabel,
    endpoint: endpointLabel,
    allowEmpty: keyless || existingSameOriginGroup !== undefined,
    placeholderMode: keyless
      ? "optional"
      : existingSameOriginGroup !== undefined
        ? "keep"
        : "required",
  });
  if (entered === null) return null;

  const newApiKey = entered.length > 0 ? entered : undefined;
  const credentialSummary = newApiKey
    ? copy.confirm.credentialNewHidden
    : existingSameOriginGroup !== undefined
      ? copy.confirm.credentialKeepExisting(existingSameOriginGroup.apiKeyMasked)
      : copy.confirm.credentialKeyless;

  const confirmed = await confirmSave(ctx, {
    scopeLabel,
    endpoint: endpointLabel,
    modelLabel,
    credentialSummary,
  });
  if (!confirmed || !ctx.canContinue()) return null;

  let updated: ModelsResponse | null;
  if (opts.scope === "provider") {
    const groupClientDiffers =
      Boolean(existingGroup?.clientType) &&
      !sameClientType(existingGroup!.clientType!, opts.clientType);
    const providerPatch: ProviderConnectionUpdate = {
      ...(!existingGroup?.baseUrl ? { baseUrl: opts.baseUrl } : {}),
      ...(!existingGroup?.clientType && !groupClientDiffers ? { clientType: opts.clientType } : {}),
      ...(newApiKey ? { apiKey: newApiKey } : {}),
    };
    updated = await reloadAndSaveModelTable(ctx, {
      provider: opts.providerId,
      modelId: opts.modelId,
      mode: "create",
      expectedGroupBaseUrl: existingGroup?.baseUrl ?? null,
      ...(existingSameOriginGroup !== undefined && !newApiKey
        ? { requireExistingGroupKey: true }
        : {}),
      ...(groupClientDiffers ? { rowPatch: { clientType: opts.clientType } } : {}),
      ...(Object.keys(providerPatch).length > 0 ? { providerPatch } : {}),
    });
  } else {
    updated = await reloadAndSaveModelTable(ctx, {
      provider: opts.providerId,
      modelId: opts.modelId,
      mode: "create",
      ...(existingSameOriginGroup !== undefined && !newApiKey
        ? { requireGroupKeyReachesUrl: opts.baseUrl }
        : {}),
      rowPatch: {
        baseUrl: opts.baseUrl,
        clientType: opts.clientType,
        ...(newApiKey ? { apiKey: newApiKey } : {}),
      },
    });
  }
  if (updated === null) return null;
  ctx.emitNotice(copy.notices.savedLogin(modelLabel, scopeLabel), "success");
  await offerSetProjectDefault(ctx, updated, { provider: opts.providerId, modelId: opts.modelId });
  return { provider: opts.providerId, modelId: opts.modelId };
}

/** Guided flow for adding a custom OpenAI-compatible (or generic protocol) endpoint. */
async function runCustomEndpointFlow(
  ctx: WizardContext,
  models: ModelsResponse,
): Promise<ModelRefDto | null> {
  const baseUrl = await promptEndpointUrl(ctx, { ollama: false });
  if (baseUrl === null) return null;

  const groupChoice = await promptCustomGroup(ctx, models, baseUrl);
  if (groupChoice === null) return null;

  const clientType = await pickProtocol(ctx, baseUrl);
  if (clientType === null) return null;

  const existingIds = new Set(
    models.models.filter((m) => m.provider === groupChoice.groupName).map((m) => m.modelId),
  );
  const modelId = await promptModelId(ctx, {
    providerId: groupChoice.groupName,
    providerLabel: providerDisplayName(groupChoice.groupName),
    endpoint: `${baseUrl} (${clientType})`,
    effectiveClientType: clientType,
    existingModelIds: existingIds,
    disallowExisting: true,
  });
  if (modelId === null) return null;

  return await finishEndpointModelSetup(ctx, models, {
    providerId: groupChoice.groupName,
    modelId,
    baseUrl,
    clientType,
    scope: groupChoice.scope,
  });
}

/** Guided flow for connecting a keyless local Ollama model on loopback. */
async function runLocalOllamaFlow(
  ctx: WizardContext,
  models: ModelsResponse,
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const existingOllama = models.providers[LOCAL_OLLAMA_GROUP];
  const existingOllamaBase = existingOllama?.baseUrl;
  const initialUrl =
    existingOllamaBase && isLoopbackHttpUrl(existingOllamaBase)
      ? existingOllamaBase
      : LOCAL_OLLAMA_BASE_URL;

  const baseUrl = await promptEndpointUrl(ctx, { ollama: true, initialValue: initialUrl });
  if (baseUrl === null) return null;

  const existingOllamaRows = models.models.filter((m) => m.provider === LOCAL_OLLAMA_GROUP);
  const existingIds = new Set(existingOllamaRows.map((m) => m.modelId));
  const modelId = await promptModelId(ctx, {
    providerId: LOCAL_OLLAMA_GROUP,
    providerLabel: LOCAL_OLLAMA_GROUP,
    endpoint: baseUrl,
    effectiveClientType: "openai-chat",
    existingModelIds: existingIds,
    isOllama: true,
    disallowExisting: true,
  });
  if (modelId === null) return null;

  // Isolate by host/protocol/rows: only use provider scope when `providers.ollama` already
  // matches this exact endpoint+protocol or is clean with no stored key or conflicting rows.
  const canUseProviderScope = existingOllamaBase
    ? sameResolvedEndpoint(existingOllamaBase, baseUrl) &&
      (!existingOllama?.clientType || sameClientType(existingOllama.clientType, "openai-chat"))
    : !existingOllama?.apiKeyMasked &&
      (!existingOllama?.clientType || sameClientType(existingOllama.clientType, "openai-chat")) &&
      existingOllamaRows.every(
        (r) =>
          Boolean(r.credential?.baseUrl) && sameResolvedEndpoint(r.credential?.baseUrl, baseUrl),
      );
  const scopeKind: CredentialScopeKind = canUseProviderScope ? "provider" : "model";
  const keepExistingOllamaKey = scopeKind === "provider" && Boolean(existingOllama?.apiKeyMasked);
  const scopeLabel = formatScopeLabel(
    ctx.projectId,
    { kind: scopeKind, provider: LOCAL_OLLAMA_GROUP, modelId },
    copy,
  );
  const modelLabel = formatSetupModelLabel({ provider: LOCAL_OLLAMA_GROUP, modelId });
  const endpointLabel = `${baseUrl} (openai-chat)`;

  const confirmed = await confirmSave(ctx, {
    scopeLabel,
    endpoint: endpointLabel,
    modelLabel,
    credentialSummary: keepExistingOllamaKey
      ? copy.confirm.credentialKeepExisting(existingOllama?.apiKeyMasked)
      : copy.confirm.credentialOllamaPlaceholder,
  });
  if (!confirmed || !ctx.canContinue()) return null;

  const providerPatch: ProviderConnectionUpdate | undefined =
    scopeKind === "provider"
      ? {
          ...(!existingOllamaBase ? { baseUrl } : {}),
          ...(!existingOllama?.clientType ? { clientType: "openai-chat" } : {}),
          ...(!keepExistingOllamaKey ? { apiKey: LOCAL_OLLAMA_PLACEHOLDER_KEY } : {}),
        }
      : undefined;

  const updated = await reloadAndSaveModelTable(ctx, {
    provider: LOCAL_OLLAMA_GROUP,
    modelId,
    mode: "create",
    ...(scopeKind === "provider"
      ? {
          expectedGroupBaseUrl: existingOllamaBase ?? null,
          ...(keepExistingOllamaKey
            ? { requireExistingGroupKey: true }
            : { disallowExistingGroupKey: true }),
          ...(providerPatch && Object.keys(providerPatch).length > 0 ? { providerPatch } : {}),
        }
      : {
          rowPatch: {
            baseUrl,
            clientType: "openai-chat",
            apiKey: LOCAL_OLLAMA_PLACEHOLDER_KEY,
          },
        }),
  });
  if (updated === null) return null;

  ctx.emitNotice(copy.notices.savedLogin(modelLabel, scopeLabel), "success");
  await offerSetProjectDefault(ctx, updated, { provider: LOCAL_OLLAMA_GROUP, modelId });
  return { provider: LOCAL_OLLAMA_GROUP, modelId };
}

type ProviderModelChoice =
  | { readonly kind: "existing"; readonly row: ModelInfo }
  | { readonly kind: "preset"; readonly modelId: string }
  | { readonly kind: "custom_id" };

/** Guided flow after selecting a built-in or existing user-defined provider in `/login`. */
async function runProviderSelectionFlow(
  ctx: WizardContext,
  models: ModelsResponse,
  candidate: ProviderCandidate,
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const endpoint = resolveProviderEndpoint(candidate.id, candidate.group, copy);
  const items: PickerItem<ProviderModelChoice>[] = [];

  if (candidate.addable) {
    items.push({
      id: "__custom_model__",
      label: copy.customModelOption.label,
      value: { kind: "custom_id" },
      description: copy.customModelOption.description,
      keywords: ["custom", "add", "new", "model", "自定义", "添加"],
    });
  }

  for (const row of candidate.chatModels) {
    const badge = copy.authBadge(modelAuthBadge(models, row));
    const displayName = row.displayName?.trim();
    const hasDistinctName = Boolean(displayName) && displayName !== row.modelId;
    const rowEndpoint = resolveModelEndpoint(
      {
        provider: row.provider,
        modelId: row.modelId,
        clientType: row.clientType,
        baseUrl: row.credential?.baseUrl,
      },
      candidate.group,
      copy,
    );
    items.push({
      id: `row:${row.modelId}`,
      label: hasDistinctName ? displayName! : row.modelId,
      value: { kind: "existing", row },
      description: hasDistinctName ? row.modelId : rowEndpoint,
      detail: `${rowEndpoint}  ${describeModelKeyStatus(models, row, copy)}`,
      badge,
      current: sameModelRef(models.defaultModel, { provider: row.provider, modelId: row.modelId }),
      keywords: [row.modelId, displayName ?? "", row.provider, badge],
    });
  }

  for (const preset of candidate.missingPresets) {
    const hasDistinctName = preset.displayName !== preset.modelId;
    items.push({
      id: `preset:${preset.modelId}`,
      label: hasDistinctName ? preset.displayName : preset.modelId,
      value: { kind: "preset", modelId: preset.modelId },
      description: hasDistinctName ? preset.modelId : endpoint,
      badge: copy.presetBadge,
      keywords: [preset.modelId, preset.displayName, candidate.id],
    });
  }

  const picked = await ctx.pick({
    title: copy.modelPicker.title(candidate.label),
    subtitle: copy.modelPicker.subtitle(endpoint),
    placeholder: copy.modelPicker.placeholder,
    emptyMessage: copy.modelPicker.empty,
    items,
    searchable: true,
  });
  if (picked === null) return null;

  if (picked.value.kind === "existing") {
    return await runLoginTargetFlow(ctx, models, {
      provider: candidate.id,
      modelId: picked.value.row.modelId,
    });
  }
  if (picked.value.kind === "preset") {
    return await addModelToProviderFlow(ctx, models, candidate.id, picked.value.modelId);
  }

  // Enter a custom model ID inside this addable provider group.
  if (candidate.id === "custom" && !candidate.group?.baseUrl) {
    const baseUrl = await promptEndpointUrl(ctx, { ollama: false });
    if (baseUrl === null) return null;
    const clientType = await pickProtocol(ctx, baseUrl);
    if (clientType === null) return null;
    const existingIds = new Set(
      models.models.filter((m) => m.provider === "custom").map((m) => m.modelId),
    );
    const modelId = await promptModelId(ctx, {
      providerId: "custom",
      providerLabel: candidate.label,
      endpoint: `${baseUrl} (${clientType})`,
      effectiveClientType: clientType,
      existingModelIds: existingIds,
      disallowExisting: true,
    });
    if (modelId === null) return null;
    return await finishEndpointModelSetup(ctx, models, {
      providerId: "custom",
      modelId,
      baseUrl,
      clientType,
      scope: "model",
    });
  }

  const existingIds = new Set(
    models.models.filter((m) => m.provider === candidate.id).map((m) => m.modelId),
  );
  const modelId = await promptModelId(ctx, {
    providerId: candidate.id,
    providerLabel: candidate.label,
    endpoint,
    effectiveClientType: candidate.group?.clientType ?? providerInfo(candidate.id)?.clientType,
    existingModelIds: existingIds,
  });
  if (modelId === null) return null;

  // If the user typed a model ID that is already configured in this provider, configure it directly.
  if (existingIds.has(modelId)) {
    return await runLoginTargetFlow(ctx, models, { provider: candidate.id, modelId });
  }
  return await addModelToProviderFlow(ctx, models, candidate.id, modelId);
}

type ProviderPickerValue =
  | { readonly kind: "custom_endpoint" }
  | { readonly kind: "ollama" }
  | { readonly kind: "provider"; readonly candidate: ProviderCandidate };

/** Top-level interactive `/login` provider/model wizard. */
export async function runLoginWizardFlow(
  ctx: WizardContext,
  models: ModelsResponse,
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const candidates = collectProviderCandidates(models);
  const readyCandidates = candidates.filter((c) => c.hasReadyModel);
  const otherCandidates = candidates.filter((c) => !c.hasReadyModel);

  const toProviderItem = (candidate: ProviderCandidate): PickerItem<ProviderPickerValue> => {
    const endpoint = resolveProviderEndpoint(candidate.id, candidate.group, copy);
    const totalCount = candidate.chatModels.length;
    const countPart = totalCount > 0 ? copy.modelCount(totalCount) : copy.presetBadge;
    const maskPart = candidate.group?.apiKeyMasked ? `  ${candidate.group.apiKeyMasked}` : "";
    return {
      id: `provider:${candidate.id}`,
      label: candidate.label,
      value: { kind: "provider", candidate },
      badge: copy.authBadge(candidate.badge),
      description: `${countPart}${maskPart}`,
      detail: endpoint,
      keywords: [candidate.id, candidate.label, endpoint],
    };
  };

  const specialItems: PickerItem<ProviderPickerValue>[] = [
    {
      id: "__custom_endpoint__",
      label: copy.customEndpointOption.label,
      value: { kind: "custom_endpoint" },
      description: copy.customEndpointOption.description,
      detail: copy.customEndpointOption.detail,
      keywords: ["custom", "openai", "compatible", "endpoint", "proxy", "自定义", "端点", "兼容"],
    },
    {
      id: "__ollama__",
      label: copy.ollamaOption.label,
      value: { kind: "ollama" },
      badge: copy.authBadge("keyless"),
      description: copy.ollamaOption.description,
      detail: copy.ollamaOption.detail,
      keywords: ["ollama", "local", "keyless", "11434", "本地", "本机", "免密钥"],
    },
  ];

  // Keep Custom endpoint and Local Ollama immediately visible within the first viewport while still
  // surfacing active ready providers at the top when there are only a few.
  const items: PickerItem<ProviderPickerValue>[] =
    readyCandidates.length <= 4
      ? [
          ...readyCandidates.map(toProviderItem),
          ...specialItems,
          ...otherCandidates.map(toProviderItem),
        ]
      : [
          ...specialItems,
          ...readyCandidates.map(toProviderItem),
          ...otherCandidates.map(toProviderItem),
        ];

  const picked = await ctx.pick({
    title: copy.providerPicker.title,
    subtitle: copy.providerPicker.subtitle(ctx.origin, ctx.projectId),
    placeholder: copy.providerPicker.placeholder,
    emptyMessage: copy.providerPicker.empty,
    items,
    searchable: true,
  });
  if (picked === null) return null;

  switch (picked.value.kind) {
    case "ollama":
      return await runLocalOllamaFlow(ctx, models);
    case "custom_endpoint":
      return await runCustomEndpointFlow(ctx, models);
    case "provider":
      return await runProviderSelectionFlow(ctx, models, picked.value.candidate);
  }
}

// ---------------------------------------------------------------------------
// /logout flow: explicit confirmation to clear ONLY the selected stored credential
// ---------------------------------------------------------------------------

type StoredCredentialChoice =
  | {
      readonly kind: "provider";
      readonly provider: string;
      readonly masked: string;
      readonly endpoint: string;
      readonly inheritedCount: number;
    }
  | {
      readonly kind: "model";
      readonly provider: string;
      readonly modelId: string;
      readonly masked: string;
      readonly endpoint: string;
      readonly hasProviderFallback: boolean;
    };

function collectStoredCredentials(
  models: ModelsResponse,
  copy: ModelSetupCopy,
): StoredCredentialChoice[] {
  const choices: StoredCredentialChoice[] = [];
  for (const [provider, conn] of Object.entries(models.providers)) {
    if (!conn.apiKeyMasked) continue;
    const inheritedCount = models.models.filter(
      (m) =>
        m.provider === provider &&
        !m.credential?.apiKeyMasked &&
        groupKeyReaches(m.credential?.baseUrl, conn.baseUrl),
    ).length;
    choices.push({
      kind: "provider",
      provider,
      masked: conn.apiKeyMasked,
      endpoint: resolveProviderEndpoint(provider, conn, copy),
      inheritedCount,
    });
  }
  for (const row of models.models) {
    const masked = row.credential?.apiKeyMasked;
    if (!masked) continue;
    const group = models.providers[row.provider];
    const hasProviderFallback =
      Boolean(group?.apiKeyMasked) && groupKeyReaches(row.credential?.baseUrl, group?.baseUrl);
    choices.push({
      kind: "model",
      provider: row.provider,
      modelId: row.modelId,
      masked,
      endpoint: resolveModelEndpoint(
        {
          provider: row.provider,
          modelId: row.modelId,
          clientType: row.clientType,
          baseUrl: row.credential?.baseUrl,
        },
        group,
        copy,
      ),
      hasProviderFallback,
    });
  }
  return choices;
}

/** Interactive `/logout` flow: selects one stored credential and clears ONLY that one after confirmation. */
export async function runLogoutFlow(
  ctx: WizardContext,
  models: ModelsResponse,
  target?: ModelRefDto,
): Promise<null> {
  const { copy } = ctx;
  const allChoices = collectStoredCredentials(models, copy);
  const hasEnvFallback = models.models.some(
    (m) => Boolean(m.envKeyMasked) || m.effective?.apiKeySource === "env",
  );

  let selected: StoredCredentialChoice | null = null;
  if (target !== undefined) {
    const row = models.models.find(
      (m) => m.provider === target.provider && m.modelId === target.modelId,
    );
    const matching = allChoices.filter((c) => {
      if (c.kind === "model") {
        return c.provider === target.provider && c.modelId === target.modelId;
      }
      if (c.provider !== target.provider) return false;
      const group = models.providers[target.provider];
      return groupKeyReaches(row?.credential?.baseUrl, group?.baseUrl);
    });
    if (matching.length === 0) {
      ctx.emitNotice(copy.notices.logoutNoneSaved(hasEnvFallback), "muted");
      return null;
    }
    if (matching.length === 1) {
      selected = matching[0]!;
    } else {
      selected = await pickStoredCredential(ctx, matching);
    }
  } else {
    if (allChoices.length === 0) {
      ctx.emitNotice(copy.notices.logoutNoneSaved(hasEnvFallback), "muted");
      return null;
    }
    selected = await pickStoredCredential(ctx, allChoices);
  }

  if (selected === null || !ctx.canContinue()) return null;

  const scopeLabel =
    selected.kind === "provider"
      ? copy.scopeProvider(ctx.projectId, providerDisplayName(selected.provider))
      : copy.scopeModel(
          ctx.projectId,
          formatSetupModelLabel({ provider: selected.provider, modelId: selected.modelId }),
        );
  const affectedNote =
    selected.kind === "provider"
      ? copy.logoutPicker.affectedProviderNote(selected.inheritedCount)
      : copy.logoutPicker.affectedModelNote;

  const confirmed = await confirmLogout(ctx, {
    scopeLabel,
    endpoint: selected.endpoint,
    masked: selected.masked,
    affectedNote,
  });
  if (!confirmed || !ctx.canContinue()) return null;

  if (selected.kind === "provider") {
    // Narrow route: clears ONLY `[providers.<provider>].api_key`, keeping baseUrl/clientType/rows.
    await saveProviderConnection(ctx.client, ctx.projectId, selected.provider, {
      clearApiKey: true,
    });
    ctx.emitNotice(copy.notices.logoutCleared(scopeLabel), "success");
    return null;
  }

  // Model-specific key: reload fresh table and clear ONLY that one row's api_key.
  const fresh = await fetchProjectModels(ctx.client, ctx.projectId);
  if (!ctx.canContinue()) return null;
  const body = buildMergedModelsUpdate(fresh, {
    kind: "clear-model-key",
    provider: selected.provider,
    modelId: selected.modelId,
  });
  if (body === null) {
    ctx.emitNotice(copy.notices.logoutAlreadyGone(scopeLabel), "muted");
    return null;
  }
  await saveProjectModels(ctx.client, ctx.projectId, body);
  ctx.emitNotice(copy.notices.logoutCleared(scopeLabel), "success");
  return null;
}

async function pickStoredCredential(
  ctx: WizardContext,
  choices: readonly StoredCredentialChoice[],
): Promise<StoredCredentialChoice | null> {
  const { copy } = ctx;
  const items: PickerItem<StoredCredentialChoice>[] = choices.map((choice) => {
    if (choice.kind === "provider") {
      const label = providerDisplayName(choice.provider);
      return {
        id: `provider:${choice.provider}`,
        label,
        value: choice,
        badge: copy.logoutPicker.providerBadge,
        description: `${choice.masked}  ${choice.endpoint}`,
        detail: copy.logoutPicker.providerDetail(
          ctx.origin,
          choice.endpoint,
          choice.inheritedCount,
        ),
        keywords: [choice.provider, label, choice.endpoint],
      };
    }
    const label = `${providerDisplayName(choice.provider)} / ${choice.modelId}`;
    const fallbackNote = choice.hasProviderFallback
      ? copy.logoutPicker.modelFallbackProvider
      : copy.logoutPicker.modelFallbackNone;
    return {
      id: `model:${choice.provider}\0${choice.modelId}`,
      label,
      value: choice,
      badge: copy.logoutPicker.modelBadge,
      description: `${choice.masked}  ${choice.endpoint}`,
      detail: copy.logoutPicker.modelDetail(ctx.origin, choice.endpoint, fallbackNote),
      keywords: [choice.provider, choice.modelId, label, choice.endpoint],
    };
  });

  const picked = await ctx.pick({
    title: copy.logoutPicker.title,
    subtitle: copy.logoutPicker.subtitle(ctx.origin, ctx.projectId),
    placeholder: copy.logoutPicker.placeholder,
    items,
    searchable: true,
  });
  return picked?.value ?? null;
}

// ---------------------------------------------------------------------------
// /default flow: select a usable chat model and update via narrow PUT /models/default
// ---------------------------------------------------------------------------

/** Interactive `/default` flow: selects a usable Project default model via narrow `PUT /models/default`. */
export async function runDefaultFlow(
  ctx: WizardContext,
  models: ModelsResponse,
  target?: ModelRefDto,
): Promise<ModelRefDto | null> {
  const { copy } = ctx;
  const chatRows = models.models.filter((m) => m.chatEligible !== false);
  const usable = chatRows.filter((m) => isModelChatUsable(models, m));
  const unavailableCount = chatRows.length - usable.length;

  let chosenRow: ModelInfo | undefined;
  if (target !== undefined) {
    chosenRow = usable.find((m) => m.provider === target.provider && m.modelId === target.modelId);
    if (chosenRow === undefined) {
      ctx.emitNotice(
        copy.notices.defaultTargetUnavailable(formatSetupModelLabel(target)),
        "warning",
      );
      return null;
    }
  } else {
    if (usable.length === 0) {
      ctx.emitNotice(copy.notices.defaultNoneUsable, "warning");
      return null;
    }

    const items: PickerItem<ModelInfo>[] = usable.map((row) => {
      const ref: ModelRefDto = { provider: row.provider, modelId: row.modelId };
      const providerLabel = providerDisplayName(row.provider);
      const displayName = row.displayName?.trim();
      const label =
        displayName && displayName !== row.modelId
          ? `${displayName} (${providerLabel})`
          : `${row.modelId} (${providerLabel})`;
      const endpoint = resolveModelEndpoint(
        {
          provider: row.provider,
          modelId: row.modelId,
          clientType: row.clientType,
          baseUrl: row.credential?.baseUrl,
        },
        models.providers[row.provider],
        copy,
      );
      const keyStatus = describeModelKeyStatus(models, row, copy);
      return {
        id: `${row.provider}\0${row.modelId}`,
        label,
        value: row,
        badge: copy.authBadge(modelAuthBadge(models, row)),
        description: formatSetupModelLabel(ref),
        detail: copy.defaultPicker.detail(endpoint, keyStatus),
        current: sameModelRef(models.defaultModel, ref),
        keywords: [row.provider, providerLabel, row.modelId, displayName ?? "", endpoint],
      };
    });

    const initialId =
      models.defaultModel !== undefined
        ? `${models.defaultModel.provider}\0${models.defaultModel.modelId}`
        : undefined;
    const picked = await ctx.pick({
      title: copy.defaultPicker.title,
      subtitle: copy.defaultPicker.subtitle(ctx.origin, ctx.projectId, unavailableCount),
      placeholder: copy.defaultPicker.placeholder,
      items,
      ...(initialId !== undefined ? { initialSelectedId: initialId } : {}),
      searchable: true,
    });
    if (picked === null) return null;
    chosenRow = picked.value;
  }

  const chosenRef: ModelRefDto = { provider: chosenRow.provider, modelId: chosenRow.modelId };
  const chosenLabel = formatSetupModelLabel(chosenRef);
  if (sameModelRef(models.defaultModel, chosenRef)) {
    ctx.emitNotice(copy.notices.alreadyDefault(chosenLabel), "info");
    return chosenRef;
  }

  const endpoint = resolveModelEndpoint(
    {
      provider: chosenRow.provider,
      modelId: chosenRow.modelId,
      clientType: chosenRow.clientType,
      baseUrl: chosenRow.credential?.baseUrl,
    },
    models.providers[chosenRow.provider],
    copy,
  );
  const currentDefault = models.defaultModel
    ? formatSetupModelLabel(models.defaultModel)
    : undefined;
  const confirmed = await confirmDefaultChange(ctx, {
    scopeLabel: `Project ${ctx.projectId}`,
    endpoint,
    currentDefault,
    nextDefault: chosenLabel,
  });
  if (!confirmed || !ctx.canContinue()) return null;

  await saveDefaultModel(ctx.client, ctx.projectId, chosenRef);
  ctx.emitNotice(copy.notices.savedDefault(chosenLabel), "success");
  return chosenRef;
}
