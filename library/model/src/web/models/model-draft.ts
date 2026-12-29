/** The model dialog's draft as pure functions. */

import type { ModelRefDto, ProviderConnectionDto } from "@prismshadow/penguin-server/api";
import { S, Currency, sameModelRef } from "@prismshadow/penguin-web/internal";
import { isVendorGroup, providerInfo } from "../../model-catalog/index";
import { envHintFor, keylessFor, isCustomLikeGroup } from "./protocol-types";
import { CUSTOM_CONTEXT_DEFAULT } from "./custom-context";
import { groupShape, inheritedConnection, type ProviderConnections } from "./connection";
import { hasModalityInput, modalityInputsOf, modalityPricesOf } from "./model-modality-prices";
import type { EffectiveConnection } from "@prismshadow/penguin-core/model-connection";
import {
  clientTypeAfterProviderChange,
  connectionPlaceholders,
  isPreset,
  type FieldErrors,
  type RowState,
} from "./model-rows";
import { priceToSubmit, usdToInput } from "./price-input";

/** What the dialog opens on, prices in the display currency: the row, moved into Custom if asked. */
export function openingRow(
  row: RowState | null,
  {
    addProvider,
    movedToCustom,
    providers,
    currency,
  }: {
    addProvider: string;
    movedToCustom: boolean;
    providers: ProviderConnections;
    currency: Currency;
  },
): RowState {
  if (row) {
    return {
      ...row,
      cacheRead: usdToInput(row.cacheRead, currency),
      cacheWrite: usdToInput(row.cacheWrite, currency),
      output: usdToInput(row.output, currency),
      modalityInputs: modalityInputsOf(row.modalityPrices, (usd) => usdToInput(usd, currency)),
      ...(movedToCustom
        ? {
            provider: "custom",
            clientType: clientTypeAfterProviderChange(
              "custom",
              row.clientType,
              inheritedConnection("custom", row.modelId, providers.custom),
            ),
          }
        : {}),
    };
  }
  // Blank means "follow the group", which the fields' placeholders say. The provider stays as named:
  // a user-defined group must not collapse into custom.
  return {
    provider: addProvider,
    modelId: "",
    original: null,
    // Off for a custom model until it is detected or switched on; a gateway's is taken to read images.
    vision: !isCustomLikeGroup(addProvider),
    contextWindow: "",
    maxTokens: "",
    fastMode: false,
    thinkingLevels: null,
    clientType: "",
    cacheRead: "",
    cacheWrite: "",
    output: "",
    modalityInputs: modalityInputsOf(undefined, (usd) => usdToInput(usd, currency)),
    baseUrl: "",
    originalBaseUrl: "",
    apiKeyInput: "",
    clearApiKey: false,
  };
}

/** What is wrong with the draft, field by field. */
export function draftErrors(
  form: RowState,
  existingRefs: readonly ModelRefDto[],
  baseUrlRequired: boolean,
): FieldErrors {
  const modelId = form.modelId.trim();
  const ref: ModelRefDto = { provider: form.provider, modelId };
  const errs: FieldErrors = {};
  if (!modelId) errs.modelId = S.models.modelIdRequired;
  else if (!sameModelRef(ref, form.original) && existingRefs.some((r) => sameModelRef(r, ref))) {
    errs.modelId = S.models.modelIdExists;
  }
  if (baseUrlRequired && !form.baseUrl.trim()) errs.baseUrl = S.models.baseUrlRequired;

  // A save replaces the whole table, so prices left out are deleted: all three are filled or none.
  const priceFields = [
    ["cacheRead", form.cacheRead.trim()],
    ["cacheWrite", form.cacheWrite.trim()],
    ["output", form.output.trim()],
  ] as const;
  const filled = priceFields.filter(([, v]) => v !== "").length;
  // A modality price needs the text prices it is stored with.
  const needsText = filled > 0 || hasModalityInput(form.modalityInputs);
  for (const [key, v] of priceFields) {
    if (v === "" && needsText) errs[key] = S.models.pricingAllOrNone;
    else if (v !== "" && !Number.isFinite(Number(v))) errs[key] = S.models.pricingInvalid;
  }
  const contextWindow = form.contextWindow.trim();
  if (contextWindow && !Number.isFinite(Number(contextWindow))) {
    errs.contextWindow = S.models.contextWindowInvalid;
  }
  const maxTokensInput = form.maxTokens.trim();
  if (maxTokensInput && !(Number.isInteger(Number(maxTokensInput)) && Number(maxTokensInput) > 0)) {
    errs.maxTokens = S.models.maxTokensInvalid;
  }
  return errs;
}

/** The row a save sends from a valid draft, and whether saving it cancels the running promotion. */
export function rowToSave(
  form: RowState,
  row: RowState | null,
  currency: Currency,
): { row: RowState; cancelsPromotion: boolean } {
  const preset = row !== null && isPreset(row);
  const modelId = form.modelId.trim();
  const contextWindow = form.contextWindow.trim();
  const cacheRead = priceToSubmit(form.cacheRead, row?.cacheRead, currency);
  const cacheWrite = priceToSubmit(form.cacheWrite, row?.cacheWrite, currency);
  const output = priceToSubmit(form.output, row?.output, currency);
  const modalityPrices =
    form.modalityInputs === undefined
      ? row?.modalityPrices
      : modalityPricesOf(
          form.modalityInputs,
          (input, stored) => priceToSubmit(input, stored, currency),
          row?.modalityPrices,
        );
  // The server drops the promotion and the schedule of a row whose price or identity changed.
  const cancelsPromotion =
    row !== null &&
    (cacheRead !== row.cacheRead ||
      cacheWrite !== row.cacheWrite ||
      output !== row.output ||
      JSON.stringify(modalityPrices ?? {}) !== JSON.stringify(row.modalityPrices ?? {}) ||
      form.provider !== row.provider ||
      modelId !== row.modelId);
  return {
    row: {
      ...form,
      modelId,
      // A preset left blank means "unknown"; any other model gets the default.
      contextWindow:
        !preset && !contextWindow ? String(CUSTOM_CONTEXT_DEFAULT) : form.contextWindow,
      cacheRead,
      cacheWrite,
      output,
      modalityPrices,
      modalityInputs: undefined,
      ...(cancelsPromotion ? { discount: undefined, offPeak: undefined } : {}),
    },
    cancelsPromotion,
  };
}

/** What the draft's blank key and URL fields say, and the variable that would answer for the key. */
export function draftHints(
  form: RowState,
  group: ProviderConnectionDto | undefined,
  inherited: EffectiveConnection,
  detectedEnvKeys: ReadonlySet<string>,
  baseUrlRequired: boolean,
): {
  apiKeyHint: string;
  baseUrlHint: string;
  envNote: string | undefined;
  liveEnvKey: string | undefined;
} {
  // What the routed client would read from the environment, for the draft as it stands.
  const liveEnv = envHintFor(
    form.provider,
    form.modelId,
    form.clientType,
    form.baseUrl,
    groupShape(group),
  );
  const liveEnvKey = liveEnv.apiKeyEnv;
  // Named only where the server saw a value: an unset variable must not read as a key.
  const envHintKey =
    !form.credential?.apiKeyMasked &&
    inherited.apiKeySource !== "provider" &&
    liveEnvKey !== undefined &&
    detectedEnvKeys.has(liveEnvKey)
      ? liveEnvKey
      : undefined;
  const { apiKey: apiKeyHint, baseUrl: baseUrlHint } = connectionPlaceholders(form, group, {
    envKey: envHintKey,
    keyless: keylessFor(
      form.provider,
      form.modelId,
      form.clientType,
      form.baseUrl,
      groupShape(group),
    ),
    baseUrlRequired,
  });
  // Where its requests then go: a vendor with two hosts says how to reach the other one, any other
  // provider names the client's default endpoint, so that nothing is sent there unannounced.
  const envNote =
    envHintKey === undefined
      ? undefined
      : envHintKey === providerInfo(form.provider)?.envKey &&
          S.models.providerEnvNotes[form.provider]
        ? S.models.providerEnvNotes[form.provider]
        : !isVendorGroup(form.provider) &&
            liveEnv.baseUrlEnv !== undefined &&
            liveEnv.defaultBaseUrl !== undefined
          ? S.models.envBaseUrlNote(liveEnv.defaultBaseUrl, liveEnv.baseUrlEnv)
          : undefined;
  return { apiKeyHint, baseUrlHint, envNote, liveEnvKey };
}
