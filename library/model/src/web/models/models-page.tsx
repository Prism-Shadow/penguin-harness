/**
 * Model config page.
 *
 * Model entries are persisted as two independent fields, `provider` and `model_id`;
 * the (provider, model_id) pair is the entry's unique key — **zero
 * concatenation** anywhere in the pipeline, `model_id` is sent to MMSP verbatim as the
 * upstream request id. The dialog's identity section = (group dropdown, upstream id input);
 * changing either one is a rename, submitted as a paired `renamedFrom` (the server uses it
 * to migrate the credential and pointers).
 *
 * The list is purely for "finding a model": grouped by vendor (group header = logo + vendor
 * name + count + the collapse chevron), with one card per model within a group — the card
 * shows only the display name + status badges (default / in use / vision / audio / fast / free /
 * discount), while context, pricing, and key status are folded into a single line of small text.
 * Clicking a card opens the config dialog (credentials, context, pricing, fast mode, plus set
 * as default for a chat model, use or stop using for a tool model — default-models.tsx — and
 * delete). The header's Default model settings opens every default at
 * once (default-models-layer.tsx). The group header's right side holds the group's actions in a fixed order
 * (group-header.ts): its balance (one menu: pin, refresh, when it was read), the connection
 * ("Not connected", which connects, or one "Connected" menu: Sync models on Penguin Go,
 * Reconnect, Disconnect — group-connection.tsx), Add model (an icon) on the groups
 * that take hand-added models (custom, vLLM, OpenRouter, TokenDance, SiliconFlow, Atlas Cloud,
 * Runcrate, user-defined), the speed test, and the gear last on every group: a menu with the
 * group's sort and the group settings (group-settings-menu.tsx, provider-settings-dialog.tsx).
 *
 * Each group orders its own models (model-sort.ts): by the price billed right now, low to high
 * unless the user picked otherwise from the gear, or by name. The choice is remembered per group
 * in this browser, applies to search results too, and leaves the group order and the chat model
 * picker alone.
 *
 * The groups stand in two areas (model-group-pins.ts): the favourites, always shown, then the
 * rest under one full-width bar that folds them away (folded by default). A star on each header,
 * shown on hover or focus, moves a group across; searching shows both areas, unfolded.
 *
 * A group holds its connection once — base URL, key and protocol in `[providers.<id>]`,
 * written by Connect and the group settings — and a model stores only what it overrides: every
 * field it leaves blank follows the group (connection.ts), and a field the group leaves blank
 * too is the client's default; the catalog is never a fallback. The dialogs say a blank field
 * follows the group without repeating the group's value, and a card prints the key the model is
 * actually used with. The "get model id / API key" external links sit next to the
 * corresponding input's label in the dialogs, never in the header. A TokenDance banner above
 * the groups offers its connect flow until the group holds a key. The group list ends with an
 * "add group" action (user-defined groups share custom's semantics; the group appears once the
 * first model saves successfully — groups are carried by the model entry's provider field).
 *
 * The page header holds two owner-only catalog actions next to the search box, both run by the
 * server: "Add new models" adds the presets the table lacks (shown only while there are some,
 * see catalog-sync.ts) and touches nothing else; "Restore defaults", behind a danger
 * confirmation, puts every built-in model back to the catalog while keeping keys and the
 * user's own models. Nothing else ever rewrites an existing row's catalog facts.
 *
 * Saving does a PUT full-table replace (models not present are deleted; an empty apiKey
 * means keep the existing value); only the owner can edit. The config dialog's Save (Add, for a
 * new model) is live once something changed and nothing is wrong; the dialog waits for the
 * write and closes only once it landed — a refused one leaves the table as it was and the draft
 * in the dialog — and closing it with unsaved edits asks first.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router";

import type {
  CredentialInfo,
  DefaultModelOffer,
  ModelProtocolDetectRequest,
  ModelRefDto,
  ModelsResponse,
  ModelOAuthErrorCode,
  ModelsUpdateRequest,
  ModelTestRequest,
  ModelUpdateEntry,
  ModelThinkingDto,
  ModelVisionDetectRequest,
  ProviderConnectionDto,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import {
  toastError,
  toastInfo,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  BoxesIcon,
  CircleAlertIcon,
  ClockIcon,
  ExternalLinkIcon,
  HandIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  StarIcon,
  TriangleAlertIcon,
  XIcon,
  ZapIcon,
  CopyIcon,
} from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardFooter,
  EntityCardTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Link,
  MetaLine,
  MetaLineItem,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderMore,
  PageHeaderSecondary,
  PageHeaderTitle,
  PasswordInput,
  InfoPopover,
  SearchInput,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  MotionItem,
  MotionList,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  cn,
  formatTokenCount,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  apiErrorText,
  useDocumentTitle,
  useProject,
  useAuth,
  useLocale,
  USD_TO_CNY,
  useTheme,
  Currency,
  formatDateTime,
  allGroupKeys,
  discountedPrice,
  fractionOff,
  groupModelRows,
  isFreeModel,
  pickModalityPrices,
  cardPriceSlot,
  sameModelRef,
  userProviderInfo,
  commitModelGroupOrder,
  loadModelGroupOrder,
  saveModelGroupOrder,
  inUseTag,
  modelTags,
  useUpdateBadges,
  dismissTodo,
  refreshProjectTodos,
  useToolBindings,
  notifyModelsChanged,
  requestDefaultModels,
  toastApiError,
  toastFailure,
  failureNode,
  toldFailure,
  toldNode,
  MENU_KEY,
  ThingMenu,
  copyAndSay,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";
import {
  AiCreateModal,
  AiCreateButtons,
  clearDraftModelRef,
  dispatchChatDefaultsChanged,
} from "@prismshadow/penguin-web/internal-hub";
import {
  MODEL_PROVIDERS,
  PENGUIN_GO_PROVIDER_ID,
  catalogEntryFor,
  fastModeProtocol,
  isAddableGroup,
  isVendorGroup,
  modelHomepageUrl,
  providerInfo,
  unroutableVendorModel,
  type FastModeProtocol,
  type ModelProviderBridgeAuth,
  type ModelProviderInfo,
  type OffPeakDiscount,
} from "../../model-catalog/index";

import { canonicalClientType, groupKeyReaches } from "@prismshadow/penguin-core/model-connection";
import { protocolPathForModel } from "./protocol-path";
import { ProtocolSuffixMenu } from "./protocol-suffix";
import { thinkingLevelName } from "../model-picker/index";
import {
  DEFAULT_CUSTOM_CLIENT_TYPE,
  detectableBaseUrl,
  envHintFor,
  keylessFor,
  isCustomLikeGroup,
  isGenericProtocolClientType,
  needsProtocolDetectOnSave,
  protocolForPersist,
  protocolSelectorValue,
  type InheritedProtocol,
  type ProtocolClientType,
} from "./protocol-types";

import {
  isGroupExpanded,
  loadExpandedProviders,
  saveExpandedProviders,
  toggleExpandedProvider,
} from "./model-group-expansion";
import {
  initialModelGroupPins,
  initialModelGroupsFolded,
  isModelGroupPinned,
  modelGroupLayout,
  pinsAfterDrop,
  storeModelGroupPins,
  storeModelGroupsFolded,
  withModelGroupPinned,
  type ModelGroupPins,
} from "./model-group-pins";
import { AddNewModelsButton, AddNewModelsConfirm, RestoreDefaultsConfirm } from "./preset-sync";
import type { PresetSyncHost } from "./preset-sync";
import {
  buildImportedRows,
  groupImportConnection,
  pickableModelIds,
  typedModelIds,
} from "./group-import";
import { CUSTOM_CONTEXT_DEFAULT } from "./custom-context";
import { ImportPickList } from "./group-import-picker";
import {
  applyProviderUpdate,
  groupKeyMissesRow,
  groupShape,
  inheritedConnection,
  rowKey,
  type ProviderConnections,
} from "./connection";

import { usageTargets, type UsageTarget } from "./default-models";
import {
  hasModalityInput,
  modalityInputErrors,
  modalityInputsOf,
  modalityPricesOf,
  ModalityPricesEditor,
  type ModalityPriceInputs,
  type ModalityPrices,
} from "./model-modality-prices";
import { cardPriceNote, cardPriceText } from "./card-price";
import {
  CONNECT_PARAM,
  EDIT_MODEL_PARAM,
  EDIT_PRICE_PARAM,
  EDIT_PROVIDER_PARAM,
  GROUP_PARAM,
} from "../connect-link";
import { ProviderSettingsDialog } from "./provider-settings-dialog";
import { GroupSettingsControl } from "./group-settings-menu";
import {
  initialModelGroupSorts,
  modelGroupSortOf,
  sortModelGroups,
  storeModelGroupSorts,
  withModelGroupSort,
  type ModelGroupSort,
} from "./model-sort";

import { formatLatency, tpsTone, ttftTone, type SpeedResult, type SpeedTone } from "./speed-test";

import { KeyAuthDialog, type KeyAuthTexts } from "./key-auth-dialog";

import {
  groupHeaderActions,
  groupKeyFromEnv,
  groupKeyStored,
  type GroupHeaderAction,
} from "./group-header";

import { GroupBalance } from "./group-balance";
import { DisconnectConfirm, GroupConfirm, GroupConnection } from "./group-connection";
import { ModelMark, ProviderMark } from "../brand-mark";
import {
  DetailsFold,
  MODEL_DIALOG_SLOTS,
  foldedErrors,
  foldedSlots,
  type ModelDialogSlot,
} from "./model-dialog-details";

import { isPinned, usePinnedBalance } from "./balance";
import { TOKENDANCE_PROVIDER_ID, TokenDanceBanner } from "./tokendance-banner";
import { ConnectDefaultOfferConfirm } from "./connect-default-offer";
import { toastDetectFailed, type DetectMiss } from "./detect-failure";
import {
  type DialogPresenceProps,
  DialogPresence,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
/**
 * The authorization flows a group's Connect dialog can run, keyed by the flow named in that
 * group's catalog descriptor. Everything the two differ in lives here — the four
 * endpoint calls and the copy — because everything else about the dialog is shared, and a
 * group picks its entry by carrying `bridgeAuth` rather than by being named in this file.
 *
 * Built per call, not at module scope: a moved module's body can run while the web host's
 * barrel is still loading, and this table reads the endpoint objects through it (the
 * endpoints module lands later than this one in the app's bundle).
 */
function keyAuth(): Record<
  ModelProviderBridgeAuth["flow"],
  { endpoints: api.KeyAuthEndpoints; texts: KeyAuthTexts }
> {
  return {
    "penguin-go": {
      endpoints: api.platformAuthEndpoints,
      texts: {
        intro: S.models.platformKeyIntro,
        appliedBody: S.models.platformKeyAppliedBody,
        errors: S.models.platformKeyErrors,
      },
    },
    modelscope: {
      endpoints: api.modelScopeAuthEndpoints,
      texts: {
        intro: S.models.modelScopeKeyIntro,
        appliedBody: S.models.modelScopeKeyAppliedBody,
        errors: S.models.modelScopeKeyErrors,
      },
    },
  };
}

/** Display currency follows the user setting (pricing is always stored in USD/million tokens; conversion happens only for display and input). */
const CURRENCY_SYMBOL: Record<Currency, string> = { USD: "$", CNY: "¥" };

/** Trailing-zero-trimmed price storage value (keeps up to 6 decimal places, for USD persistence). */
function trimNum(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return String(Math.round(v * 1e6) / 1e6);
}

/** Trailing-zero-trimmed input value (keeps up to 4 decimal places): absorbs floating-point noise from USD<->CNY(x7) round trips. The card prints prices through card-price.ts. */
function trim4(v: number): string {
  if (!Number.isFinite(v)) return "0";
  return String(Math.round(v * 1e4) / 1e4);
}

/** USD storage string -> input string in the selected currency (for edit-form initialization; empty value passes through). */
function usdToInput(usdStr: string, currency: Currency): string {
  const t = usdStr.trim();
  if (!t) return "";
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return currency === "CNY" ? trim4(n * USD_TO_CNY) : trim4(n);
}

/** Input string in the selected currency -> USD storage string (converted before submit; empty/invalid passes through). */
function inputToUsd(inputStr: string, currency: Currency): string {
  const t = inputStr.trim();
  if (!t) return "";
  const n = Number(t);
  if (!Number.isFinite(n)) return t;
  return currency === "CNY" ? trimNum(n / USD_TO_CNY) : trimNum(n);
}

/**
 * In-page Map key for a paired reference — the same NUL-separated shape the server uses, and
 * never persisted. Keys every per-model side table the page holds: speed results, spend totals.
 */
const refMapKey = (provider: string, modelId: string) => `${provider}\u0000${modelId}`;

/** Numeric input filter: context window keeps digits only. */
export function digitsOnly(v: string): string {
  return v.replace(/[^\d]/g, "");
}

/** Numeric input filter: pricing keeps digits and **at most one** decimal point. */
export function decimalOnly(v: string): string {
  const cleaned = v.replace(/[^\d.]/g, "");
  const i = cleaned.indexOf(".");
  return i === -1 ? cleaned : cleaned.slice(0, i + 1) + cleaned.slice(i + 1).replace(/\./g, "");
}

/**
 * The client type an entry carries of its own after it is moved into `provider`, where
 * `inherited` is the protocol a row there follows when it sets none (the group's table; none by
 * default).
 *
 * A group that decides a protocol is followed: the entry drops whatever it carried and stores
 * nothing, so it speaks what the rest of the group speaks and keeps following a later change of
 * the group's protocol. A custom-like group is the exception for a generic protocol the entry
 * already chose — protocol detection and the in-field picker manage those, and the choice stays.
 * Moving to Custom with nothing to follow keeps a generic protocol and otherwise switches to
 * the generic OpenAI Chat Completions client — an unroutable or vendor-pinned type must not
 * leak into a custom group. Every other group keeps the current value: a first-party group
 * auto-routes by id.
 */
export function clientTypeAfterProviderChange(
  provider: string,
  current: string,
  inherited: InheritedProtocol = {},
): string {
  const generic = current.trim() !== "" && isGenericProtocolClientType(current);
  if (inherited.clientType?.trim()) return isCustomLikeGroup(provider) && generic ? current : "";
  if (provider !== "custom") return current;
  return generic ? current : "openai-chat";
}

/**
 * An input check first resolves an unset protocol without updating the draft mid-check.
 * Manual and save-time detection apply the result immediately.
 */
type DetectMode = "manual" | "save" | "input";

/**
 * What a detection run yields. The server probes neighbouring forms of the URL that was
 * typed, so it reports back which one actually served the protocol; `baseUrl` carries that
 * form only when it differs from what the field held, i.e. only when the field needs
 * correcting.
 */
interface DetectOutcome {
  clientType: string;
  baseUrl?: string;
}

/** Local edit state for one model row (string-typed for form use; parsed uniformly on save). */
export interface RowState {
  /** False for a tool model (GET /models): an image, speech or web model, never a chat candidate. */
  chatEligible?: boolean;
  /**
   * Vendor id (entry field, i.e. group membership): a value not in the catalog list is a
   * user-defined group, kept **verbatim** — an operation that only edits the key,
   * for instance, must not silently rewrite it to custom; each forms its own group when
   * displayed (see model-grouping).
   */
  provider: string;
  /** Upstream model id (i.e. the stored model_id, sent to MMSP verbatim). */
  modelId: string;
  /**
   * The identity as loaded (paired reference): differing from the current (provider,
   * modelId) in either field means a rename — submitted as a paired renamedFrom, which the
   * server uses to migrate the credential and pointers. null for a new entry.
   */
  original: ModelRefDto | null;
  /**
   * What the model is called: the user's own name, or the built-in catalog's. Absent means the
   * model has no name (a custom one, or a catalog row loaded before the name was filled in) and
   * asks the server to inherit the catalog's; the empty string means a name the user cleared,
   * which is a different request — see rowToEntry.
   */
  displayName?: string;
  /** Vision defaults to supported on saved rows. Only the add dialog edits input capabilities. */
  vision: boolean;
  /** Saved rows show the DTO's audio flag. On a new row, absent means off and untouched. */
  audioInput?: boolean;
  /** Environment variable name used as fallback when api_key is empty (given by the server based on catalog/protocol). */
  envKey?: string;
  /** Masked preview of the env-fallback value (only for a keyless row with no base URL anywhere; the plaintext never leaves the server). */
  envKeyMasked?: string;
  contextWindow: string;
  /** Per-model max output tokens ("" = inherit the Agent setting): caps output per request; user-only, never preset by the catalog. */
  maxTokens: string;
  /**
   * Per-model fast mode (premium faster serving tier, MMSP `fast_mode`): off by default;
   * user-only, never preset by the catalog, editable on every model (preset ones included).
   * Models without a fast tier reject requests carrying it, hence the standing hint while ON.
   */
  fastMode: boolean;
  /**
   * The row's own thinking-level override: the levels the thinking pickers list, a subset of
   * `thinking.derived` (at least two). Null = no override, the pickers list the derived levels.
   */
  thinkingLevels: ModelThinkingDto["derived"] | null;
  /** What the server derived for the row as saved (read-only); absent from an older server. */
  thinking?: ModelThinkingDto;
  /**
   * The row's OWN MMSP client type — an override of its group's. Empty means the row follows its
   * group (connection.ts): a gateway preset follows its group's protocol, a vendor preset is
   * routed by the vendor family its id begins with, and a NEW custom model starts with nothing
   * selected until the user picks from the base URL field's suffix or a detection run fills it
   * in. Never persisted empty for a custom-like entry that would otherwise resolve to no
   * protocol — see protocolForPersist.
   */
  clientType: string;
  /** Price buckets in USD per million tokens: the list price, any promotion kept in `discount`. */
  cacheRead: string;
  cacheWrite: string;
  output: string;
  /**
   * The row's per-modality and per-call prices beside the three text prices above (USD), carried
   * through every save so a whole-table write never drops them. Absent: text prices throughout.
   */
  modalityPrices?: ModalityPrices;
  /** The dialog's fields for them, in the display currency (set only while the dialog edits a row). */
  modalityInputs?: ModalityPriceInputs;
  /**
   * The running promotion the server reports for this row: a fraction off the list price above
   * (0.5 = half price), stored outside the config file and applied when usage is priced. Absent
   * when the row has none.
   */
  discount?: number;
  /**
   * The platform's peak/off-peak schedule the server reports for this row (Penguin Go's sync
   * stores it): the card's off-peak badge follows it. A save that changes the price or identity
   * drops it, as it drops the promotion. Absent when the platform sent none.
   */
  offPeak?: OffPeakDiscount;
  /**
   * The row's OWN base URL input (empty = follow the group, else the client's default endpoint);
   * compared against originalBaseUrl to decide omit/override/clear (null).
   */
  baseUrl: string;
  originalBaseUrl: string;
  /** Newly entered API key of the row's own; empty means keep the existing value. */
  apiKeyInput: string;
  clearApiKey: boolean;
  /** The row's OWN stored key (masked) and base URL; a group key is in the page's providers map. */
  credential?: CredentialInfo;
}

/** The row's current paired reference (the config's unique key). */
export function rowRef(row: Pick<RowState, "provider" | "modelId">): ModelRefDto {
  return { provider: row.provider, modelId: row.modelId };
}

/**
 * After saving a model config, which entries the defaultModel / visionModel pointers should
 * point to (always paired references).
 *
 * The key case is a **rename** (either provider or model_id changes): if a pointer still
 * points at the old reference, what gets submitted is a reference no longer present in
 * models, and the server responds with a flat 400 (it validates that defaultModel/
 * visionModel must be in models).
 */
export function nextPointers(args: {
  /** The paired reference being edited; null for a new model. */
  editing: ModelRefDto | null;
  /** The paired reference after saving (differing from editing in either field means a rename). */
  ref: ModelRefDto;
  action: DialogAction;
  defaultModel: ModelRefDto | undefined;
  visionModel: ModelRefDto | undefined;
}): { defaultModel: ModelRefDto | undefined; visionModel: ModelRefDto | undefined } {
  const { editing, ref, action, defaultModel, visionModel } = args;
  const isNew = editing === null;
  const renamedFrom = !isNew && !sameModelRef(editing, ref) ? editing : null;
  const follow = (p: ModelRefDto | undefined) => (sameModelRef(p, renamedFrom) ? ref : p);
  return {
    defaultModel:
      action === "setDefault"
        ? ref
        : // The first model added (when there was no previous default) is auto-set as default.
          isNew && !defaultModel
          ? ref
          : follow(defaultModel),
    visionModel: action === "setVisionModel" ? ref : follow(visionModel),
  };
}

/** Fields in the config dialog that can be highlighted red on error (keys match RowState field names, so they can be cleared per edit action). */
type FieldErrors = Partial<
  Record<
    "modelId" | "baseUrl" | "contextWindow" | "maxTokens" | "cacheRead" | "cacheWrite" | "output",
    string
  >
>;

/** Match the catalog by the loaded identity. A custom model can belong to a vendor group. */
function isPreset(row: RowState): boolean {
  return (
    row.original !== null &&
    catalogEntryFor(row.original.provider, row.original.modelId) !== undefined
  );
}

/**
 * MMSP's compatible clients that speak an OpenAI protocol, plus the deprecated bare `openai`
 * alias: an entry pinned to one of them names no vendor, so its endpoint cannot be inferred
 * (see the dialog's base URL policy). `openai-official` is deliberately absent — it is
 * OpenAI's own client, with OpenAI's default endpoint.
 */
const OPENAI_COMPATIBLE_CLIENT_TYPES: ReadonlySet<string> = new Set([
  "openai",
  "openai-chat",
  "openai-responses",
  "openai-chat-vllm-adapter",
  "openai-embedding",
]);

/**
 * What to tell the owner of an entry its vendor group cannot route — `null` when there is
 * nothing wrong with it, `"custom"` when there is: an id of no vendor family MMSP knows, added
 * by hand into a group that routes by id, belongs under a custom group where a protocol can be
 * picked or detected. `clientType` is the protocol the entry is used with — its own, else its
 * group's — since a group protocol set in the group settings routes it too.
 *
 * Judged on the CURRENT reference rather than the identity as loaded (isPreset): an id the
 * user has just retyped is a different model.
 */
export function unroutableFix(
  provider: string,
  modelId: string,
  clientType: string,
): "custom" | null {
  return unroutableVendorModel(provider, modelId, clientType) ? "custom" : null;
}

/**
 * Whether this row already has (or will have, after this edit) an API key: its own, a key typed
 * into the dialog and not saved yet, its group's, or an env fallback the server proved is set —
 * the ladder connection.ts's rowKey walks, with the group's stored connection beside it.
 * `clearApiKey` drops the row's OWN key only, so a row whose group holds a key keeps a key
 * through a clear.
 */
export function hasKey(row: RowState, group?: ProviderConnectionDto): boolean {
  return rowKey(row, group).source !== "none";
}

/**
 * The model card's key status line, most specific first: a key typed but not yet saved has no
 * mask of its own and just reads as configured; otherwise the mask of the key the row is used
 * with — its own, its group's, or a detected env fallback's (the server reports that one only
 * where the environment may lend it) — so every source of a key reads alike, and "not
 * configured" only where there is none. The source is the card's tooltip's business
 * (keyStatusNote), not this line's.
 */
export function keyStatusText(row: RowState, group?: ProviderConnectionDto): string {
  const key = rowKey(row, group);
  if (key.source === "none") return S.models.noKey;
  return key.masked ?? S.models.keyConfigured;
}

/**
 * The quiet note on a card's key status naming where an inherited key comes from — the group's
 * key, or the environment — and nothing for a key that is the model's own (or typed in), which
 * needs no explaining.
 */
export function keyStatusNote(row: RowState, group?: ProviderConnectionDto): string | undefined {
  const { source } = rowKey(row, group);
  if (source === "provider") return S.models.keyFromGroup;
  if (source === "env") return S.models.readFromEnv;
  return undefined;
}

/**
 * A counter that advances on every clock hour, for prices that change with the time of day.
 *
 * DeepSeek's off-peak rate starts and ends on the hour, and every window a catalog schedule can
 * express is hour-aligned, so waking once an hour is enough to keep a card honest — a page left
 * open at 08:59 would otherwise still be promising half price at 09:05. It re-aims at the next
 * hour each time rather than running on a fixed interval, so it neither drifts nor fires 60
 * times to catch one transition.
 */
function useHourTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (): void => {
      const now = new Date();
      const next = new Date(now);
      next.setMinutes(0, 0, 0);
      next.setHours(next.getHours() + 1);
      timer = setTimeout(() => {
        setTick((n) => n + 1);
        schedule();
      }, next.getTime() - now.getTime());
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return tick;
}

/**
 * What to call a model in prose — its display name, or its upstream id when it has none.
 *
 * The blank test is `trim()`, not `!== undefined`: the display name is optional and the dialog
 * clears it to an empty string, so `displayName ?? modelId` would quote an empty name back at
 * the user — which is how a save confirmation came to read 「」.
 */
export function modelLabelOf(displayName: string | undefined, modelId: string): string {
  return displayName?.trim() || modelId;
}

/**
 * What to store for one price bucket on submit: the value as typed, or — when the field still
 * holds exactly what was loaded into it — the stored number byte for byte.
 *
 * Loading rounds the stored USD to four decimals so it is typeable (`usdToInput`), so
 * re-encoding an untouched field would commit that rounding as the new price: a silent edit of
 * a number nobody changed. Small, but not nothing — a catalog row listed at CNY 0.05 per
 * million lands on $0.0071 instead of $0.00714285…, which is a price change: the save would
 * cancel the row's promotion, and a scheduled row would leave the catalog's peak price and
 * lose its off-peak mark. Editing the field is what makes the typed value authoritative.
 */
export function priceToSubmit(
  formValue: string,
  storedUsd: string | undefined,
  currency: Currency,
): string {
  if (
    storedUsd !== undefined &&
    storedUsd !== "" &&
    formValue.trim() === usdToInput(storedUsd, currency)
  ) {
    return storedUsd;
  }
  return inputToUsd(formValue, currency);
}

/** DTO -> row edit state (exported for unit tests): provider and modelId are both entry fields, never decomposed. */
export function toRow(m: ModelsResponse["models"][number]): RowState {
  const row: RowState = {
    provider: m.provider,
    modelId: m.modelId,
    original: { provider: m.provider, modelId: m.modelId },
    ...(m.chatEligible === false ? { chatEligible: false } : {}),
    vision: m.vision !== false,
    audioInput: m.audio === true,
    contextWindow: m.contextWindow !== undefined ? String(m.contextWindow) : "",
    maxTokens: m.maxTokens !== undefined ? String(m.maxTokens) : "",
    fastMode: m.fastMode === true,
    thinkingLevels: m.thinkingLevels ?? null,
    clientType: m.clientType ?? "",
    cacheRead: m.pricing ? String(m.pricing.cacheRead) : "",
    cacheWrite: m.pricing ? String(m.pricing.cacheWrite) : "",
    output: m.pricing ? String(m.pricing.output) : "",
    baseUrl: m.credential?.baseUrl ?? "",
    originalBaseUrl: m.credential?.baseUrl ?? "",
    apiKeyInput: "",
    clearApiKey: false,
  };
  if (m.displayName !== undefined) row.displayName = m.displayName;
  if (m.envKey !== undefined) row.envKey = m.envKey;
  if (m.envKeyMasked !== undefined) row.envKeyMasked = m.envKeyMasked;
  if (m.credential) row.credential = m.credential;
  if (m.discount !== undefined) row.discount = m.discount;
  if (m.thinking !== undefined) row.thinking = m.thinking;
  if (m.pricing !== undefined) {
    const modalityPrices = pickModalityPrices(m.pricing);
    if (Object.keys(modalityPrices).length > 0) row.modalityPrices = modalityPrices;
  }
  if (m.offPeak !== undefined) row.offPeak = m.offPeak;
  return row;
}

/**
 * The env-fallback variables the server proved are set (exported for unit tests): it reports
 * `envKeyMasked` only for a variable that currently holds a value, and an environment is
 * process-wide, so one row carrying it settles the question for every entry reading the same
 * variable. A hint may promise "leave this empty and the environment covers it" only for a
 * variable in here — elsewhere the page cannot tell a set variable from an absent one, and an
 * empty field would leave the model with no key at all.
 */
export function detectedEnvKeys(rows: readonly RowState[]): Set<string> {
  const keys = new Set<string>();
  for (const row of rows) {
    if (row.envKeyMasked !== undefined && row.envKey !== undefined) keys.add(row.envKey);
  }
  return keys;
}

/**
 * Whether the model dialog offers the fast-mode switch for a draft row, and on which protocol
 * the parameter would travel.
 *
 * `protocol` is the routed MMSP client's own answer (see fastModeProtocol): `undefined`
 * means that client rejects `fast_mode` — or the id routes to no client at all — so arming
 * the switch could only produce a turn-killing error, and it is not offered. `show` adds
 * the one exception: a row that already stores fast mode keeps its switch regardless, because a
 * value that arrived another way (a hand-edited config, `penguin config model add
 * --fast-mode`, or an upstream id renamed afterwards) has to remain switchable off — the
 * runtime rejection tells the user to turn it off in the model settings, and that has to be
 * true. `protocol` also picks the warning copy: only Anthropic's fast mode is a gated
 * research preview.
 *
 * The client type and base URL are the ones the entry will actually be USED with — its own,
 * else what it inherits from its group (`inherited`, none by default) — and for a custom-like
 * entry that resolves to none, the compatible client it will be saved on: a custom-like group
 * leaves the protocol empty until detection or a manual pick fills it in, and fastModeProtocol
 * would then
 * fall back to routing by model id. Typing an id that routes to a client with no fast tier
 * (`kimi-k3`, `deepseek-v4-pro`) into a custom group would hide a switch that the persisted
 * `openai-chat` entry can in fact serve. An empty result keeps the id-based routing the preset
 * and vendor groups genuinely use.
 */
export function fastModeState(
  row: Pick<RowState, "provider" | "modelId" | "clientType" | "baseUrl" | "fastMode">,
  inherited: {
    clientType?: string | undefined;
    baseUrl?: string | undefined;
  } = {},
): { protocol: FastModeProtocol | undefined; show: boolean } {
  const clientType =
    row.clientType.trim() ||
    inherited.clientType?.trim() ||
    (isCustomLikeGroup(row.provider) ? DEFAULT_CUSTOM_CLIENT_TYPE : "");
  const protocol = fastModeProtocol(
    row.modelId.trim(),
    clientType || undefined,
    row.baseUrl.trim() || inherited.baseUrl?.trim() || undefined,
  );
  return { protocol, show: protocol !== undefined || row.fastMode };
}

/**
 * What the model dialogs' API key and base URL fields say while blank (exported for unit tests).
 * Where the group's setting covers a blank field, the field says so and nothing more — not the
 * group's URL, not its masked key: those are the group's, shown in its settings.
 *
 * - API key, most specific first: a key of the model's own means keep it; a group key that
 *   reaches the model (connection.ts) means it follows the group; a variable the environment
 *   holds (`envKey`, only where nothing else covers the model) means the environment answers; a
 *   group key that does NOT reach the model — its own base URL is on another origin — is said
 *   outright, since the card will read "not configured"; a model its client calls without a key
 *   (`keyless`: an open MMSP or vLLM server) says a blank sends none; otherwise the field asks
 *   for a key.
 * - Base URL: the group's setting where it has one; else, where the field is required (it
 *   cannot be saved blank), a request to enter one; else that a blank one uses the default,
 *   without naming it.
 */
export function connectionPlaceholders(
  draft: Pick<RowState, "provider" | "modelId" | "baseUrl" | "credential">,
  group: ProviderConnectionDto | undefined,
  {
    envKey,
    keyless = false,
    baseUrlRequired,
  }: { envKey?: string | undefined; keyless?: boolean; baseUrlRequired: boolean },
): { apiKey: string; baseUrl: string } {
  const inherited = inheritedConnection(draft.provider, draft.modelId, group, draft.baseUrl);
  const apiKey = draft.credential?.apiKeyMasked
    ? S.models.apiKeyKeepHint
    : inherited.apiKeySource === "provider"
      ? S.models.inheritFromGroup
      : envKey !== undefined
        ? S.models.apiKeyEnvHint(envKey)
        : groupKeyMissesRow(draft.baseUrl, group)
          ? S.models.keyNotReachedNote
          : keyless
            ? S.models.apiKeyKeylessHint
            : S.models.apiKeyEnterHint;
  const baseUrl =
    inherited.baseUrl !== undefined
      ? S.models.inheritFromGroup
      : baseUrlRequired
        ? S.models.baseUrlExample
        : S.models.baseUrlDefault;
  return { apiKey, baseUrl };
}

/**
 * Row edit state -> wire entry (exported for unit tests): the single funnel into the config PUT.
 * A model sends only what it sets of its own; `group` is its group's stored connection, against
 * which a blank protocol is judged (see protocolForPersist).
 */
export function rowToEntry(row: RowState, group?: ProviderConnectionDto): ModelUpdateEntry {
  // provider and modelId are always submitted as separate fields ((provider, modelId) is the entry's unique key, no concatenation).
  const entry: ModelUpdateEntry = { provider: row.provider, modelId: row.modelId };
  // Rename (either provider or model_id changing is a key change): include the original paired reference so the server
  // migrates the credential and unknown fields (otherwise a full-table replace would drop them).
  if (row.original && !sameModelRef(row.original, rowRef(row))) {
    entry.renamedFrom = row.original;
  }
  // Display name: submitted whenever the row carries one at all, the empty string included —
  // absent means "inherit whatever the catalog calls this model" and empty means "the user
  // cleared it", so a row that simply has no name must not travel as a deletion. The server
  // only persists a name that differs from the built-in catalog (keeps preset configs clean).
  if (row.displayName !== undefined) entry.displayName = row.displayName.trim();
  const cw = Number(row.contextWindow.trim());
  if (row.contextWindow.trim() && Number.isFinite(cw)) entry.contextWindow = cw;
  // Only the row's own protocol: a blank one follows the group. The exception is a custom-like
  // entry that would resolve to none, which could not start (see protocolForPersist); preset /
  // vendor rows keep "" so MMSP routes by the id's vendor family.
  const clientType = protocolForPersist(
    row.provider,
    row.clientType,
    inheritedConnection(row.provider, row.modelId, group),
  );
  if (clientType) entry.clientType = clientType;
  // Supported by default: submit false only when explicitly marked "unsupported" (preset vision models and checked custom models aren't persisted).
  if (!row.vision) entry.vision = false;
  // A full-table PUT must never turn a saved connection's reported capability into an override.
  if (row.original === null && row.audioInput !== undefined) entry.audioInput = row.audioInput;
  // Output cap ("" = inherit the Agent setting): submitted only when filled; omitting clears the stored annotation.
  const mt = Number(row.maxTokens.trim());
  if (row.maxTokens.trim() && Number.isFinite(mt) && mt > 0) entry.maxTokens = mt;
  // Off by default: submitted only when enabled (omitting clears the stored annotation; the server never persists false).
  if (row.fastMode) entry.fastMode = true;
  // No override travels as nothing (omitting clears the stored one).
  if (row.thinkingLevels !== null) entry.thinkingLevels = row.thinkingLevels;
  const cr = Number(row.cacheRead.trim());
  const cwr = Number(row.cacheWrite.trim());
  const out = Number(row.output.trim());
  if (
    row.cacheRead.trim() &&
    row.cacheWrite.trim() &&
    row.output.trim() &&
    Number.isFinite(cr) &&
    Number.isFinite(cwr) &&
    Number.isFinite(out)
  ) {
    entry.pricing = { cacheRead: cr, cacheWrite: cwr, output: out, ...row.modalityPrices };
  }
  // The promotion is never sent: the server keeps the stored one unless this entry renames
  // the row or changes its price.
  if (row.apiKeyInput.trim()) entry.apiKey = row.apiKeyInput.trim();
  if (row.clearApiKey) entry.clearApiKey = true;
  const baseUrl = row.baseUrl.trim();
  if (baseUrl !== row.originalBaseUrl) {
    // Submit only on change: non-empty overrides, empty explicitly sets null to clear.
    entry.baseUrl = baseUrl ? baseUrl : null;
  }
  return entry;
}

/**
 * Private drag payload type of a provider-group reorder. Deliberately NOT the sidebar's
 * group MIME: the sidebar renders alongside this page, so one shared type would let a
 * group dragged out of the conversation list paint a drop line here (and vice versa) —
 * two unrelated orders that happen to be dragged the same way.
 */
const MODEL_GROUP_DRAG_MIME = "application/x-penguin-model-group";

/**
 * Is the drag in flight one of our group reorders? `types` is readable during dragover
 * (unlike getData), so the payload authorizes the drop rather than React state alone:
 * without it, a `dragGroup` left behind by a header that unmounted mid-drag would make the
 * page swallow an unrelated drag, paint a phantom line, and commit on release.
 */
const isModelGroupDrag = (e: ReactDragEvent): boolean =>
  e.dataTransfer.types.includes(MODEL_GROUP_DRAG_MIME);

/** Dragging a group needs a pointer that can drag — HTML5 drag-and-drop never fires from touch (the sidebar's query). */
const DRAG_POINTER_QUERY = "(hover: hover) and (pointer: fine)";

export function ModelsPage() {
  useDocumentTitle(S.models.title);
  const { currentProject, agents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const isOwner = currentProject?.role === "owner";
  /** The Models trail's raised badge, or undefined — "Add new models" and the notice appear with it. */
  const badges = useUpdateBadges();
  /** The raised trail: the notice under the title, which "Dismiss" puts down. */
  const todo = badges.todos.models;
  /** What "Add new models" would add, dismissed or not: the header button and its confirmation. */
  const presetDelta = badges.presetDelta;
  /** What the trail says, read at render time: `S` is a live binding swapped on locale change. */
  const syncNote = presetDelta ? S.todo.presetUpdates(presetDelta.count) : "";
  /** The notice's confirmation of adding the new presets is open (it lists the refs the delta named). */
  const [syncConfirmOpen, setSyncConfirmOpen] = useState(false);
  /** "Restore defaults" is waiting on its danger confirmation. */
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const userId = useAuth().user?.userId ?? null;
  /** Per-model speed results (in-memory, reset on every project switch; "pending" while that model's turn is running). */
  const [speedResults, setSpeedResults] = useState<Map<string, SpeedResult | "pending">>(new Map());
  /** Group whose speed-test confirmation dialog is open (provider id). */
  const [speedFor, setSpeedFor] = useState<string | null>(null);
  /** Group currently being speed-tested (provider id); tests run strictly one model at a time. */
  const [speedRunning, setSpeedRunning] = useState<string | null>(null);
  /**
   * The running test was asked to stop. A ref for the loop, which reads it between probes; the
   * state mirror disables the stop button meanwhile, since the probe in flight still has to
   * come back before the loop can see it.
   */
  const speedStopRef = useRef(false);
  const [speedStopping, setSpeedStopping] = useState(false);
  /** The balance pinned beside the user name, so its group's header keeps the pin to undo it. */
  const pinnedBalance = usePinnedBalance();

  const [rows, setRows] = useState<RowState[] | null>(null);
  /** Every group's stored connection (`[providers.<id>]`), off the same responses as `rows`. */
  const [providers, setProviders] = useState<ProviderConnections>({});
  const [defaultModel, setDefaultModel] = useState<ModelRefDto | undefined>(undefined);
  // Vision model used for read_file's proxy reads (describes images for session models with vision=false).
  const [visionModel, setVisionModel] = useState<ModelRefDto | undefined>(undefined);
  /** The plugins' tool bindings, read again whenever the table changes (it changes the candidates). */
  const toolBindings = useToolBindings(rows ? projectId : null, null, { refreshKey: rows });
  /** The bindings a row can serve, each marked when it is chosen for it (default-models.tsx). */
  const usageOf = (row: RowState | undefined): UsageTarget[] =>
    row ? usageTargets(rowRef(row), toolBindings.bindings, locale) : [];
  /** Edit target: paired reference of an existing row. */
  const [editing, setEditing] = useState<ModelRefDto | null>(null);
  /** The dialog was asked for over the model's price (modelPricePath). */
  const [editingPrice, setEditingPrice] = useState(false);
  /**
   * Whether the dialog about to open should already have moved its row into the custom
   * group: set by a card's "move to custom group" action, which is a shortcut into the
   * config dialog rather than a write of its own — the move needs a protocol and a base URL,
   * and the dialog is where those are picked and confirmed.
   */
  const [editingMovedToCustom, setEditingMovedToCustom] = useState(false);
  /** Target group (provider id) for adding a model: taken from the group header entry point, falling back to custom when empty. */
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // Only group-header toggles are persisted. Searching temporarily reveals matching groups.
  const [expanded, setExpanded] = useState<Set<string>>(() => loadExpandedProviders(projectId));
  // Project resolved on first load / switched: swap in that Project's persisted expansion set.
  useEffect(() => {
    setExpanded(loadExpandedProviders(projectId));
  }, [projectId]);
  /**
   * This Project's manual group order (empty = the catalog's own sequence). Hydrated and
   * re-hydrated exactly like the expansion set above, and written back on every drop.
   */
  const [groupOrder, setGroupOrder] = useState<readonly string[]>(() =>
    loadModelGroupOrder(projectId),
  );
  useEffect(() => {
    setGroupOrder(loadModelGroupOrder(projectId));
  }, [projectId]);
  /**
   * Which groups stay out of the fold: the user's differences from the default pinned set
   * (model-group-pins.ts), per browser like the sidebar nav's, so not re-read on a Project switch.
   */
  const [groupPins, setGroupPins] = useState(initialModelGroupPins);
  /**
   * How each group orders its models, where the user changed it from price low to high
   * (model-sort.ts); per browser like the pins, so not re-read on a Project switch.
   */
  const [groupSorts, setGroupSorts] = useState(initialModelGroupSorts);
  /** The UI language, which a sort by name collates in. */
  const { locale } = useLocale();
  /** Whether the collapsible groups are folded away under their bar; folded by default, remembered per browser. */
  const [groupsFolded, setGroupsFolded] = useState(initialModelGroupsFolded);
  /**
   * The group whose star takes focus once its header re-mounts in the other area: moving a
   * group moves its section to another container, and the star that had focus goes with the
   * old one — a keyboard user would be dropped onto <body>.
   */
  const lockFocusRef = useRef<string | null>(null);
  /** The fold bar: where focus goes when the moved group lands in the folded (inert) area. */
  const foldBarRef = useRef<HTMLButtonElement | null>(null);
  /**
   * Whether the reorder gesture is offered at all. A stored order still APPLIES without
   * it: the arrangement is per Project and implicit, so there is nothing to degrade —
   * a phone renders what its owner arranged at a desk.
   */
  const [canDrag, setCanDrag] = useState(() => window.matchMedia(DRAG_POINTER_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(DRAG_POINTER_QUERY);
    const onChange = (e: MediaQueryListEvent) => setCanDrag(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  /** Group header being dragged (its provider id) and the live drop hint (target group + which edge). */
  const [dragGroup, setDragGroup] = useState<string | null>(null);
  const [groupDropHint, setGroupDropHint] = useState<{ key: string; after: boolean } | null>(null);
  /** Group (provider id) whose Disconnect confirmation is open (its Connected menu's last row). */
  const [disconnectFor, setDisconnectFor] = useState<string | null>(null);
  /** Group (provider id) whose settings dialog (the header's gear) is open. */
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  /** Vendor group (provider id) whose authorization dialog is open (groups that publish a key-minting flow only). */
  const [oauthFor, setOauthFor] = useState<string | null>(null);
  /** Whether the open authorization actually wrote a key — see the dialog's `onClose`. */
  const keyLanded = useRef(false);
  /**
   * The default model the key it wrote offers, asked about once the dialog is dismissed: the
   * dialog reports the outcome first, and a question on top of it would hide that.
   */
  const landedOffer = useRef<DefaultModelOffer | undefined>(undefined);
  /** A connect's offer of its group's model as the default, while the question is open. */
  const [defaultOffer, setDefaultOffer] = useState<DefaultModelOffer | null>(null);
  /** User-defined group (provider id) whose delete confirmation is open (built-in groups never offer this). */
  const [deleteGroupFor, setDeleteGroupFor] = useState<string | null>(null);
  /** "Add group" popup (user-defined group): create-only hands off to that group's add-model dialog, import mode fills the group from its endpoint (see AddGroupDialog). */
  const [addGroupOpen, setAddGroupOpen] = useState(false);
  /** "Add models with AI" dialog: the prompt goes to the Project's default agent. */
  const [aiAddOpen, setAiAddOpen] = useState(false);
  /** Initial load failure: shown inline only when the whole page has no content (there's no context to pop a toast against). */
  const [loadError, setLoadError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // Currency follows the user setting (toggled in sidebar settings).
  const { currency } = useTheme();

  /**
   * Lifetime Token total per model, keyed by the paired reference. Fetched on its own rather
   * than folded into the model list: it is telemetry hanging off a configuration page, and a
   * stats failure must cost the figure, not the page — so the failure path just leaves the map
   * empty and every card renders without its number.
   */
  const [usedTokens, setUsedTokens] = useState<Map<string, number>>(new Map());
  const hourTick = useHourTick();

  /** Takes in a table the server answered with: the rows, the groups' connections, the two refs. */
  const adopt = useCallback(
    (res: ModelsResponse) => {
      setRows(res.models.map(toRow));
      setProviders(res.providers ?? {});
      setDefaultModel(res.defaultModel);
      setVisionModel(res.visionModel);
      // The first-run guide is waiting for a key, or the dialog for the new rows.
      if (projectId) notifyModelsChanged(projectId);
    },
    [projectId],
  );

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoadError(null);
    try {
      adopt(await api.getModels(projectId, null));
    } catch (e) {
      setLoadError(failureNode(e, { what: "a Project's models could not be listed" }));
    }
    try {
      const totals = await api.getUsageModelTotals(projectId);
      setUsedTokens(
        new Map(totals.totals.map((t) => [refMapKey(t.provider, t.modelId), t.tokens])),
      );
    } catch {
      // Fail-soft, and deliberately silent: the page's job is configuring models, and a figure
      // that could not be read is shown as absent rather than as an error the user cannot act on.
      setUsedTokens(new Map());
    }
  }, [projectId, adopt]);

  /** Reads the table from nothing. */
  const reload = useCallback(() => {
    setRows(null);
    // Speed results are keyed by (provider, model_id) only, so another Project's identically
    // named model would inherit a timing measured against a different endpoint and key —
    // drop them along with the rows they annotate whenever the active Project changes.
    setSpeedResults(new Map());
    void load();
  }, [load]);

  // Back on the page, its table stands until the new one is here, and so does a dialog open on it.
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    if (readFor.current === projectId) void load();
    else reload();
    readFor.current = projectId;
  }, [projectId, load, reload]);

  /**
   * A tool model's "Use model": the model is chosen for every binding it can serve and is not
   * chosen for yet, one by one, and one toast names the ones it took. A refused write is its own
   * toast; the rest still go. Resolves with whether any landed, which closes the dialog.
   */
  const useModel = async (ref: ModelRefDto): Promise<boolean> => {
    const row = rows?.find((r) => sameModelRef(rowRef(r), ref));
    if (!row) return false;
    const taken: string[] = [];
    for (const target of usageOf(row).filter((t) => !t.current)) {
      if (await toolBindings.bind(target.key, ref)) taken.push(target.title);
    }
    if (taken.length > 0) toastSuccess(S.models.used(taken));
    return taken.length > 0;
  };

  /**
   * A tool model's "Stop using model": each binding it is chosen for is unbound, and one toast
   * names them. A refused write is its own toast; the rest still go.
   */
  const stopUsingModel = async (ref: ModelRefDto): Promise<boolean> => {
    const row = rows?.find((r) => sameModelRef(rowRef(r), ref));
    if (!row) return false;
    const removed: string[] = [];
    for (const target of usageOf(row).filter((t) => t.current)) {
      if (await toolBindings.bind(target.key, null)) removed.push(target.title);
    }
    if (removed.length > 0) toastSuccess(S.models.stoppedUsing(removed));
    return removed.length > 0;
  };

  /**
   * Writes the whole table (the dialog's Save / Add, set default, set vision model, delete).
   * Resolves with whether it landed. On failure the table on screen stays as the server last
   * answered — nothing that was not written shows as if it had been — and the error is a toast;
   * a dialog that asked keeps its draft open for a retry.
   */
  const persist = async (
    nextRows: RowState[],
    nextDefault: ModelRefDto | undefined,
    /** The vision model to store; undefined keeps the stored one (if its row is still there), null clears it. */
    nextVision: ModelRefDto | null | undefined,
    /**
     * Success toast text (defaults to "saved"; null shows none, for a caller that reports the
     * outcome itself); on failure this function shows an error toast instead.
     */
    successText?: string | null,
    /** Group connections written in the same request (an import writes its group's once). */
    providerUpdates?: Record<string, ProviderConnectionUpdate>,
  ): Promise<boolean> => {
    if (!projectId) return false;
    setBusy(true);
    // The vision model pointer must point to a row that still exists and isn't marked "doesn't support images" (invalidated on delete/re-annotation).
    const effectiveVision =
      nextVision && nextRows.some((r) => sameModelRef(rowRef(r), nextVision) && r.vision)
        ? nextVision
        : nextVision === null
          ? null
          : undefined;
    // Each row's blank fields are judged against its group as this request will leave it.
    const groupAfter = (id: string) =>
      providerUpdates?.[id] !== undefined
        ? applyProviderUpdate(providers[id], providerUpdates[id]!)
        : providers[id];
    try {
      const body: ModelsUpdateRequest = {
        models: nextRows.map((r) => rowToEntry(r, groupAfter(r.provider))),
      };
      if (providerUpdates !== undefined) body.providers = providerUpdates;
      if (nextDefault) body.defaultModel = nextDefault;
      if (effectiveVision !== undefined) body.visionModel = effectiveVision;
      const res = await api.putModels(projectId, body);
      adopt(res);
      // Default model changed: drop the stored draft's model selection so the draft chat
      // follows the new default (a stored pick would otherwise pin the old model forever).
      if (userId && res.defaultModel && !sameModelRef(res.defaultModel, defaultModel)) {
        clearDraftModelRef(userId, projectId);
      }
      if (successText !== null) toastSuccess(successText ?? S.common.saved);
      return true;
    } catch (e) {
      toastApiError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /**
   * The groups on screen, each one's models in that group's sort. `hourTick` re-sorts on the
   * hour: a price sort reads the rate billed right now, which an off-peak tier changes.
   */
  const groups = useMemo(
    () =>
      rows
        ? sortModelGroups(groupModelRows(rows, query, groupOrder), groupSorts, new Date(), locale)
        : [],
    [rows, query, groupOrder, groupSorts, locale, hourTick],
  );
  /**
   * Every group the library could show, empty built-ins included — the sequence a drop is
   * committed against, so a provider currently holding no models keeps its catalog place
   * rather than arriving as a newcomer the day one is added to it.
   */
  const allKeys = useMemo(() => allGroupKeys(rows ?? []), [rows]);
  /** Env-fallback variables the server reported a value for: the only ones a key hint may promise. */
  const envKeysDetected = useMemo(() => detectedEnvKeys(rows ?? []), [rows]);
  /** Non-empty search query: groups are filtered to matches and force-opened while it lasts. */
  const searching = query.trim() !== "";

  const followDefault = (ref: ModelRefDto) => {
    if (!projectId) return;
    if (userId) clearDraftModelRef(userId, projectId);
    dispatchChatDefaultsChanged({ projectId, defaultModel: ref });
  };

  /** A first connection opens the settings with any new defaults already stored. */
  const offerDefault = (offer: DefaultModelOffer) => {
    if (offer.current === undefined) {
      if (providerInfo(offer.model.provider)?.connectTools) followDefault(offer.model);
      requestDefaultModels();
    } else setDefaultOffer(offer);
  };

  /** The end of a connect dialog's dismissal: the question its key's offer asks, then a clean slate. */
  const endConnect = () => {
    if (landedOffer.current !== undefined) offerDefault(landedOffer.current);
    keyLanded.current = false;
    landedOffer.current = undefined;
  };

  // The first-run guide's 「连接」: open on the provider's connect flow once, then drop the
  // parameter so a reload or a Back does not start it again.
  const [searchParams, setSearchParams] = useSearchParams();
  const connectAsked = searchParams.get(CONNECT_PARAM);
  useEffect(() => {
    if (connectAsked === null || rows === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete(CONNECT_PARAM);
    setSearchParams(next, { replace: true });
    if (isOwner && providerInfo(connectAsked)?.bridgeAuth !== undefined) setOauthFor(connectAsked);
  }, [connectAsked, rows, isOwner, searchParams, setSearchParams]);

  // A failed request's way here: open on that model's dialog once, the same way.
  const editProvider = searchParams.get(EDIT_PROVIDER_PARAM);
  const editModel = searchParams.get(EDIT_MODEL_PARAM);
  useEffect(() => {
    if (editProvider === null || editModel === null || rows === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete(EDIT_PROVIDER_PARAM);
    next.delete(EDIT_MODEL_PARAM);
    next.delete(EDIT_PRICE_PARAM);
    setSearchParams(next, { replace: true });
    setEditingMovedToCustom(false);
    setEditing({ provider: editProvider, modelId: editModel });
    setEditingPrice(searchParams.has(EDIT_PRICE_PARAM));
  }, [editProvider, editModel, rows, searchParams, setSearchParams]);

  // The model picker's 「配置密钥」: open on the provider's group, unfolded and in view, once.
  const groupAsked = searchParams.get(GROUP_PARAM);
  const [groupShown, setGroupShown] = useState<string | null>(null);
  useEffect(() => {
    if (groupAsked === null || rows === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete(GROUP_PARAM);
    setSearchParams(next, { replace: true });
    setExpanded((now) => new Set(now).add(groupAsked));
    if (!isModelGroupPinned(groupAsked, groupPins)) setGroupsFolded(false);
    setGroupShown(groupAsked);
  }, [groupAsked, rows, searchParams, setSearchParams, groupPins]);
  useEffect(() => {
    if (groupShown === null) return;
    document
      .querySelector(`[data-group="${CSS.escape(groupShown)}"]`)
      ?.scrollIntoView({ block: "start" });
    setGroupShown(null);
  }, [groupShown]);

  /**
   * What the two catalog actions (preset-sync.tsx) run against: this Project's saved table, the
   * page's busy flag, and the Models badge re-probe. Null until a Project is open.
   */
  const presetHost: PresetSyncHost | null = projectId
    ? {
        projectId,
        adopt,
        setBusy,
        refreshTodos: () => refreshProjectTodos(projectId),
      }
    : null;

  const syncPlatformModels = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const res = await api.syncPlatformModels(projectId);
      adopt(res);
      if (res.added === 0 && res.updated === 0) toastInfo(S.models.platformUpToDate);
      else toastSuccess(S.models.platformSyncResult(res.added, res.updated));
      // Built-in Penguin Go models the platform's catalog does not list: the sync cannot add them,
      // and saying nothing would read as "there is nothing to add".
      if (res.unlisted !== undefined && res.unlisted.length > 0) {
        toastInfo(S.models.platformUnlisted(res.unlisted.length));
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "platform_reauthorization_required") {
        keyLanded.current = false;
        setOauthFor(PENGUIN_GO_PROVIDER_ID);
      } else {
        toastApiError(error);
      }
    } finally {
      setBusy(false);
    }
  };

  /**
   * Why the group speed test leaves a model out, in the reader's words; undefined when it tests
   * it. A tool model is probed with the request of a binding that accepts it (a short recording
   * for speech recognition, a sentence to speak, a search, a page to read, a small picture), so
   * one nothing in the Project uses has no probe, and a video model's would take minutes and
   * cost the most of any.
   */
  const speedSkipReason = (row: RowState): string | undefined => {
    if (row.chatEligible !== false) return undefined;
    const jobs = usageOf(row);
    if (jobs.length === 0) return S.models.speedSkipUnused;
    if (jobs.every((job) => job.key === "t2v")) return S.models.speedSkipVideo;
    return undefined;
  };

  /**
   * Group speed test: one real request per model, strictly sequential (concurrent probes
   * trip provider rate limits), each result written to the card as it lands. The
   * confirmation dialog (speedFor) has already warned about quota by the time this runs.
   * A stop takes effect between probes: the one in flight is not abandoned (its request is
   * already billed), its result lands like the others, and no further probe starts.
   */
  const runSpeedTest = async (providerId: string) => {
    if (!projectId || !rows) return;
    const targets = rows.filter((r) => r.provider === providerId);
    speedStopRef.current = false;
    setSpeedRunning(providerId);
    try {
      for (const row of targets) {
        if (speedStopRef.current) break;
        const key = refMapKey(row.provider, row.modelId);
        const skipped = speedSkipReason(row);
        if (skipped !== undefined) {
          setSpeedResults((prev) => new Map(prev).set(key, { ok: false, skipped }));
          continue;
        }
        setSpeedResults((prev) => new Map(prev).set(key, "pending"));
        try {
          const res = await api.testModel(projectId, {
            provider: row.provider,
            modelId: row.modelId,
            speed: true,
          });
          setSpeedResults((prev) => new Map(prev).set(key, res));
        } catch (e) {
          setSpeedResults((prev) =>
            new Map(prev).set(key, {
              ok: false,
              message: apiErrorText(e),
            }),
          );
        }
      }
    } finally {
      setSpeedRunning(null);
      setSpeedStopping(false);
    }
  };

  const stopSpeedTest = () => {
    speedStopRef.current = true;
    setSpeedStopping(true);
  };

  /**
   * Import-mode landing from the add-group dialog: one table PUT carrying the group's connection
   * (base URL, protocol, key — written once, in `[providers.<name>]`) and the appended rows,
   * which inherit it — whether they were ticked in the endpoint's list or typed by hand; `done`
   * is the toast the dialog words for either. Returns persist's verdict so the dialog stays up
   * (fields intact) when saving failed; the table then stays as it stood, so the dialog's own
   * name check does not report the name as taken on the retry.
   */
  const importGroup = async (
    nextRows: RowState[],
    name: string,
    connection: ProviderConnectionUpdate,
    done: string,
  ): Promise<boolean> => {
    if (!projectId) return false;
    const ok = await persist(nextRows, defaultModel, visionModel, done, { [name]: connection });
    if (!ok) return false;
    setAddGroupOpen(false);
    return true;
  };
  const editingRow =
    editing !== null ? rows?.find((r) => sameModelRef(rowRef(r), editing)) : undefined;
  const closeModelDialog = () => {
    setEditing(null);
    setEditingPrice(false);
    setEditingMovedToCustom(false);
    setAddingTo(null);
  };

  if (!projectId) return null;

  /**
   * Header toggles are inert while searching: every rendered group is force-opened (see
   * isGroupExpanded), so a flip would change nothing visibly and only silently mutate the
   * state restored once the query clears. Computed outside the state updater (sidebar
   * toggleGroup convention): the persistence write is a side effect, and updaters must
   * stay pure (double-invoked in StrictMode).
   */
  const toggleGroup = (id: string) => {
    if (searching) return;
    const next = toggleExpandedProvider(expanded, id);
    setExpanded(next);
    saveExpandedProviders(projectId, next);
  };

  /** Adopts new pin choices — the header's star and a drop across the areas — unless nothing changed. */
  const savePins = (next: ModelGroupPins) => {
    if (next === groupPins) return;
    storeModelGroupPins(next);
    setGroupPins(next);
  };

  /** Adopts a group's sort from its gear menu (store-then-set), unless it is the current one. */
  const chooseSort = (id: string, sort: ModelGroupSort) => {
    const next = withModelGroupSort(groupSorts, id, sort);
    if (next === groupSorts) return;
    storeModelGroupSorts(next);
    setGroupSorts(next);
  };

  /** Fold or unfold the collapsible groups (store-then-set, as toggleGroup). */
  const toggleGroupsFolded = () => {
    const next = !groupsFolded;
    storeModelGroupsFolded(next);
    setGroupsFolded(next);
  };

  /**
   * Drag-reorder wiring of one group header. Returns the props the header row spreads and
   * the edge a drop would land on, or nothing at all when the gesture is not offered:
   * without a drag-capable pointer, and while a search query is active — the query filters
   * the list to matches, so a drop there would commit an arrangement made against a subset
   * the user is about to dismiss.
   */
  const groupDragProps = (key: string) => {
    if (!canDrag || searching) {
      return { header: {}, dropEdge: null as "above" | "below" | null };
    }
    const dragging = dragGroup;
    /** Which half of the header the pointer is in — the edge the drop would land on. */
    const edgeOf = (e: ReactDragEvent) => {
      const rect = e.currentTarget.getBoundingClientRect();
      return e.clientY - rect.top > rect.height / 2;
    };
    const acceptsDrop = dragging !== null && dragging !== key;
    return {
      header: {
        draggable: true,
        onDragStart: (e: ReactDragEvent) => {
          // dragstart fires AT the source node, so target === currentTarget exactly when
          // the header row itself is what the browser picked up. A drag begun on anything
          // inside it that is natively draggable (selected text, a link) belongs to that
          // element, and claiming it would overwrite its payload and effect and turn a
          // release over any other header into a silent reorder.
          if (e.target !== e.currentTarget) return;
          e.dataTransfer.setData(MODEL_GROUP_DRAG_MIME, key);
          e.dataTransfer.effectAllowed = "move" as const;
          setDragGroup(key);
        },
        onDragEnd: () => {
          setDragGroup(null);
          setGroupDropHint(null);
        },
        onDragOver: (e: ReactDragEvent) => {
          if (!acceptsDrop || !isModelGroupDrag(e)) return;
          e.preventDefault();
          // preventDefault alone only says "a drop may land here"; the effect still has to
          // be one effectAllowed permits, or a modifier held during the drag resolves it to
          // "none" and the drop event never fires.
          e.dataTransfer.dropEffect = "move";
          const after = edgeOf(e);
          setGroupDropHint((prev) =>
            prev?.key === key && prev.after === after ? prev : { key, after },
          );
        },
        // dragleave also fires when the pointer merely crosses onto one of the header's OWN
        // children — the collapse button spans most of the row, and up to six actions
        // follow it — so clearing unconditionally strobes the indicator. relatedTarget is
        // where the drag is going: still inside means nothing changed.
        onDragLeave: (e: ReactDragEvent) => {
          const to = e.relatedTarget;
          if (to instanceof Node && e.currentTarget.contains(to)) return;
          setGroupDropHint((prev) => (prev?.key === key ? null : prev));
        },
        onDrop: (e: ReactDragEvent) => {
          if (!acceptsDrop || dragging === null || !isModelGroupDrag(e)) return;
          e.preventDefault();
          const next = commitModelGroupOrder(groupOrder, allKeys, dragging, key, edgeOf(e));
          // commitModelGroupOrder hands back its input for a drop that moves nothing: no state
          // update, and no freshly allocated identical array written to storage.
          if (next !== groupOrder) {
            setGroupOrder(next);
            saveModelGroupOrder(projectId, next);
          }
          // A drop on a header in the other area moves the group into that area too.
          savePins(pinsAfterDrop(groupPins, dragging, key));
          setDragGroup(null);
          setGroupDropHint(null);
        },
      },
      dropEdge:
        acceptsDrop && groupDropHint?.key === key
          ? groupDropHint.after
            ? ("below" as const)
            : ("above" as const)
          : null,
    };
  };

  // Which dialog the open authorization runs: the group's descriptor decides, so a group with
  // a bridge flow gets the shared bridge dialog and every other authorizable group gets the
  // PKCE one. Null means the open group authorizes some other way (or none).
  const oauthFlow = oauthFor === null ? undefined : providerInfo(oauthFor)?.bridgeAuth?.flow;
  const oauthKeyAuth = oauthFlow === undefined ? null : keyAuth()[oauthFlow];

  /** TokenDance's rows, for the banner: shown while the group has models and no key of its own. */
  const tokenDanceRows = rows?.filter((row) => row.provider === TOKENDANCE_PROVIDER_ID) ?? [];
  const showTokenDanceBanner =
    tokenDanceRows.length > 0 && !groupKeyStored(providers[TOKENDANCE_PROVIDER_ID]);
  /**
   * How many of a group's models use its group key: those with no key of their own that the key
   * reaches (no base URL of their own, or one on the group's origin).
   */
  const groupKeyUsers = (id: string) =>
    rows?.filter(
      (r) =>
        r.provider === id &&
        !r.credential?.apiKeyMasked &&
        groupKeyReaches(r.originalBaseUrl, providers[id]?.baseUrl),
    ).length ?? 0;

  /**
   * A group header's trailing side (group-header.ts decides what the group offers): what the
   * group's account says, in words — the balance, the connection, a speed test under way — then
   * one "⋯" menu holding every action on the group (group-settings-menu.tsx).
   */
  const renderGroupActions = (
    group: (typeof groups)[number],
    actions: readonly GroupHeaderAction[],
    keyStored: boolean,
    pin: { pinned: boolean; onToggle: () => void },
  ): ReactNode => {
    const { provider } = group;
    const id = provider.id;
    const running = speedRunning === id;
    return (
      <>
        {actions.includes("balance") && (
          <GroupBalance projectId={projectId} provider={provider} connection={providers[id]} />
        )}
        {actions.includes("connect") && (
          // One control: "Not connected", which connects when pressed, or a "Connected" menu
          // (Sync models on Penguin Go, Reconnect, Disconnect); a member reads the status alone.
          <GroupConnection
            provider={provider}
            connected={keyStored}
            isOwner={isOwner}
            busy={busy}
            actions={{
              onConnect: () => {
                keyLanded.current = false;
                setOauthFor(id);
              },
              onSyncModels: () => void syncPlatformModels(),
              onDisconnect: () => setDisconnectFor(id),
            }}
          />
        )}
        {running && (
          <Badge variant="outline" data-speed-running="">
            <Spinner />
            {S.models.speedTesting}
          </Badge>
        )}
        <GroupSettingsControl
          provider={provider}
          sort={modelGroupSortOf(groupSorts, id)}
          onSort={(sort) => chooseSort(id, sort)}
          onSettings={isOwner ? () => setSettingsFor(id) : undefined}
          pin={pin}
          busy={busy}
          actions={{
            // Only the groups that take hand-added models: custom, vLLM, the gateways that list
            // a fraction of what they serve, and user-defined ones. The server enforces it too
            // (model_not_addable).
            addModel: actions.includes("addModel")
              ? { onClick: () => setAddingTo(id), disabled: busy }
              : undefined,
            // One row for both directions: it starts a run (after the confirmation) and, while
            // this group's run is going, stops it. Every other group's waits its turn.
            speedTest: actions.includes("speedTest")
              ? {
                  running,
                  onClick: () => (running ? stopSpeedTest() : setSpeedFor(id)),
                  disabled: busy || (running ? speedStopping : speedRunning !== null),
                }
              : undefined,
            // Whole-group delete, user-defined groups only: a built-in group is catalog identity.
            deleteGroup: actions.includes("deleteGroup")
              ? { onClick: () => setDeleteGroupFor(id), disabled: busy }
              : undefined,
          }}
        />
      </>
    );
  };

  /**
   * One group, a kit `Section` that folds (`Collapsible`): its header — the fold trigger (the
   * group's mark, name, count and chevron), the recommended badge, the favourite star that moves
   * it between the favourites and the folded area, and its actions — and its model cards. The
   * trigger's fill stays inside the page's column, and the star keeps its slot whether it shows
   * or not, so the header has one width at rest and under the pointer.
   */
  const renderGroup = (group: (typeof groups)[number]) => {
    const open = isGroupExpanded(expanded, group.provider.id, searching);
    const pinned = isModelGroupPinned(group.provider.id, groupPins);
    const drag = groupDragProps(group.provider.id);
    const keyStored = groupKeyStored(providers[group.provider.id]);
    const actions = groupHeaderActions(group.provider, {
      isOwner,
      keyStored,
      keyFromEnv: groupKeyFromEnv(group.rows),
      balancePinned: isPinned(pinnedBalance, projectId, group.provider.id),
    });
    const pinVerb = pinned ? S.models.unpinGroup : S.models.pinGroup;
    const togglePin = () => savePins(withModelGroupPinned(groupPins, group.provider.id, !pinned));
    return (
      // The section is a size container: the header's words give way to its own width, which
      // the sidebar narrows while the viewport stays wide.
      <Section
        key={group.provider.id}
        data-group={group.provider.id}
        data-pinned={pinned || undefined}
        className="group/provider @container/provider relative"
      >
        <Collapsible
          open={open}
          onOpenChange={() => toggleGroup(group.provider.id)}
          className="flex flex-col gap-3"
        >
          {/* The header is also the drag handle that reorders the group (groupDragProps). It
              wraps rather than squeezing: when the name and the actions no longer fit on one
              line, the actions take a line of their own under it, so a name is never cut to
              make room for them. */}
          {/* A pointer click on the header's own blank stretch (beside the name, not on a
              control) folds the group too, so the whole bar is the target. The trigger stays the
              control for the keyboard and screen readers. */}
          <SectionHeader
            {...drag.header}
            onClick={(e) => {
              const target = e.target as HTMLElement;
              const blank =
                target === e.currentTarget ||
                (target.parentElement === e.currentTarget && target.tagName === "H2");
              if (blank) toggleGroup(group.provider.id);
            }}
            className={`flex flex-wrap items-center ${canDrag && !searching ? "cursor-grab" : ""}`}
          >
            <SectionTitle className="min-w-0 flex-auto flex-nowrap gap-1">
              <CollapsibleTrigger
                render={<Button variant="ghost" size="sm" className="min-w-0 shrink" />}
              >
                <ProviderMark id={group.provider.id} label={group.provider.label} />
                <Truncate className="min-w-0">{group.provider.label}</Truncate>
                {/* The count as the model picker writes it: a bare number, with the words kept
                    for assistive technology. */}
                <span aria-hidden className="text-muted-foreground font-normal tabular-nums">
                  {group.rows.length}
                </span>
                <span className="sr-only">{S.models.modelCount(group.rows.length)}</span>
                <ChevronRightIcon
                  data-icon="inline-end"
                  className={`motion-chevron text-muted-foreground ${open ? "rotate-90" : ""}`}
                />
              </CollapsibleTrigger>
              {group.provider.recommended && (
                <Badge variant="outline" className="@max-lg/provider:hidden">
                  {S.models.recommendedGroup}
                </Badge>
              )}
              {/* The favourite star: a quiet ghost icon in a slot of its own. A favourite shows it
                  filled at rest; any other group shows it on the header's hover or the star's
                  focus. On a narrow header it leaves the row for the group's menu, which carries
                  the same action for touch. A view preference, so members have it too. */}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      ref={(el: HTMLButtonElement | null) => {
                        if (el === null || lockFocusRef.current !== group.provider.id) return;
                        lockFocusRef.current = null;
                        el.focus();
                        // A group that lands in the folded (hidden) area cannot take focus: the
                        // bar that unfolds it is the nearest place to stand.
                        if (document.activeElement !== el) {
                          queueMicrotask(() => foldBarRef.current?.focus());
                        }
                      }}
                      variant="ghost"
                      size="icon-sm"
                      data-pin=""
                      aria-pressed={pinned}
                      aria-label={`${S.models.pinGroup} ${group.provider.label}`}
                      onClick={(e) => {
                        // A keyboard toggle follows its group into the other area (lockFocusRef).
                        if (e.currentTarget.matches(":focus-visible")) {
                          lockFocusRef.current = group.provider.id;
                        }
                        togglePin();
                      }}
                      className={`text-muted-foreground @max-lg/provider:hidden ${
                        pinned
                          ? ""
                          : "opacity-0 group-hover/provider:opacity-100 focus-visible:opacity-100"
                      }`}
                    />
                  }
                >
                  <StarIcon
                    className={`transition-[fill] duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast) ${pinned ? "fill-current" : "fill-transparent"}`}
                  />
                </TooltipTrigger>
                <TooltipContent>{pinVerb}</TooltipContent>
              </Tooltip>
            </SectionTitle>
            <SectionAction className="ms-auto gap-1">
              {renderGroupActions(group, actions, keyStored, { pinned, onToggle: togglePin })}
            </SectionAction>
          </SectionHeader>
          <CollapsibleContent>
            <SectionContent className="grid grid-cols-1 gap-3 p-1 @2xl/provider:grid-cols-2">
              {group.rows.length === 0 ? (
                // An empty group only ever occurs for custom (always shown when there's no search
                // query, to host the add entry point).
                <p className="text-muted-foreground col-span-full py-2 text-center text-sm">
                  {S.models.groupEmptyHint}
                </p>
              ) : (
                group.rows.map((row) => (
                  <ModelCard
                    key={`${row.provider}:${row.modelId}`}
                    row={row}
                    group={providers[row.provider]}
                    currency={currency}
                    isDefault={sameModelRef(rowRef(row), defaultModel)}
                    isVisionModel={sameModelRef(rowRef(row), visionModel)}
                    speed={speedResults.get(refMapKey(row.provider, row.modelId))}
                    usedTokens={usedTokens.get(refMapKey(row.provider, row.modelId))}
                    hourTick={hourTick}
                    inUse={usageOf(row)
                      .filter((target) => target.current)
                      .map((target) => target.title)}
                    onOpen={() => {
                      setEditingMovedToCustom(false);
                      setEditing(rowRef(row));
                    }}
                    onMoveToCustom={
                      isOwner
                        ? () => {
                            setEditingMovedToCustom(true);
                            setEditing(rowRef(row));
                          }
                        : undefined
                    }
                  />
                ))
              )}
            </SectionContent>
          </CollapsibleContent>
        </Collapsible>
        {/* The drop line, drawn against the whole group, so "below" reads as after this group
            and its cards. Absolutely placed: it costs no layout and paints over what follows. */}
        {drag.dropEdge !== null && (
          <div
            aria-hidden
            className={`bg-primary pointer-events-none absolute inset-x-0 h-0.5 rounded-full ${
              drag.dropEdge === "above" ? "-top-2.5" : "-bottom-2.5"
            }`}
          />
        )}
      </Section>
    );
  };

  /** The two areas (model-group-pins.ts), each in the page's group order. */
  const layout = modelGroupLayout(groups, (group) => group.provider.id, groupPins, {
    searching,
    folded: groupsFolded,
  });

  return (
    <PageFrame>
      {/* The header holds search, Default model settings, "Add new models" while presets are
            waiting, the create pair (the group form and the AI path, the one primary) and, for the
            owner, Restore defaults in the "…" menu, where what does not fit goes too. A member
            reads why nothing here is editable behind the title's "?". The groups scroll under the
            header, which stands on the window's top row; on a phone it scrolls with them, as its
            two rows would take too much of the screen. The notices sit under it. */}
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>
            {S.models.title}
            {!isOwner && (
              <InfoPopover subject={S.models.title}>{S.models.readOnlyHint}</InfoPopover>
            )}
          </PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <SearchInput
            size="sm"
            value={query}
            onValueChange={setQuery}
            placeholder={S.models.searchPlaceholder}
            aria-label={S.models.searchPlaceholder}
          />
          <PageHeaderSecondary>
            {/* Every default at once: chat, the multimodal operations and the tools. */}
            <Button size="sm" variant="outline" onClick={requestDefaultModels}>
              {S.defaultModels.title}
            </Button>
            {/* "Add new models" appears only while new presets are actually waiting; its
                accessible name carries what is waiting. It follows what is waiting, not the
                trail: dismissing the notice leaves this button, or those presets could never be
                added again short of "Restore defaults". Owner-only. */}
            {isOwner && presetDelta && presetHost && (
              <AddNewModelsButton
                onOpen={() => setSyncConfirmOpen(true)}
                disabled={busy || rows === null}
                note={syncNote}
              />
            )}
            {/* The manual path is the group form, and says so: the page's one Add group. Only
                    the form needs the table: AddGroupDialog is mounted behind `rows`. */}
            {isOwner && (
              <Button
                size="sm"
                variant="outline"
                disabled={rows === null}
                onClick={() => setAddGroupOpen(true)}
              >
                <HandIcon aria-hidden />
                {S.models.addGroup}
              </Button>
            )}
          </PageHeaderSecondary>
          {/* The AI path is left live without the table precisely because a failed load is
                  one of the things it can repair. */}
          {isOwner && <AiCreateButtons size="sm" onAi={() => setAiAddOpen(true)} />}
          {/* It resets the whole model configuration but the API keys, so it waits in the menu,
              behind a confirmation. */}
          {isOwner && (
            <PageHeaderMore>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || rows === null}
                onClick={() => setRestoreOpen(true)}
              >
                <RotateCcwIcon />
                {S.models.restoreDefaults}
              </Button>
            </PageHeaderMore>
          )}
        </PageHeaderActions>
      </PageHeader>

      <div className="flex flex-col gap-4 empty:hidden">
        {loadError && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}

        {/* Last stop on the Models trail, in the one notice shape every page's "update all"
              takes: what is waiting, the add itself (confirm-first), and a way to put it down.
              Only new presets are counted (catalog-sync.ts). */}
        {isOwner && todo && (
          <Alert data-todo-notice="">
            <RefreshCwIcon />
            <AlertTitle>{syncNote}</AlertTitle>
            <AlertAction className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                disabled={syncing}
                onClick={() => setSyncConfirmOpen(true)}
              >
                {syncing && <Spinner />}
                {S.todo.updateNow}
              </Button>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={S.todo.dismiss}
                      onClick={() => dismissTodo(projectId, "models", todo.signature)}
                    />
                  }
                >
                  <XIcon />
                </TooltipTrigger>
                <TooltipContent>{S.todo.dismiss}</TooltipContent>
              </Tooltip>
            </AlertAction>
          </Alert>
        )}

        {/* While the TokenDance group has models but no key: its own connect flow, pitched as
              the way to skip setting keys by hand. */}
        {isOwner && showTokenDanceBanner && (
          <TokenDanceBanner
            onConnect={() => {
              keyLanded.current = false;
              setOauthFor(TOKENDANCE_PROVIDER_ID);
            }}
          />
        )}
      </div>

      {rows === null ? (
        // A failed load says so above, with nothing below pretending to load.
        loadError === null && (
          <div className="flex flex-col gap-4" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex items-center gap-2 border-b pb-2">
                <Skeleton className="size-5 rounded-md" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="ms-auto size-7 rounded-md" />
              </div>
            ))}
          </div>
        )
      ) : rows.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BoxesIcon />
            </EmptyMedia>
            <EmptyTitle>{S.models.empty}</EmptyTitle>
          </EmptyHeader>
          {isOwner && (
            <EmptyContent>
              <Button size="sm" variant="outline" onClick={() => setAddingTo("custom")}>
                <PlusIcon />
                {S.models.addCustom}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : groups.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchIcon />
            </EmptyMedia>
            <EmptyTitle>{S.models.noSearchResults}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" onClick={() => setQuery("")}>
              {S.models.clearSearch}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        // The model library: the favourite groups, the bar folding the rest away, Add group.
        // A group favourited, unfavourited, added or removed enters and leaves as a list row, and
        // the groups around it close up (the kit's MotionList); a search filters at once.
        <div className="relative flex flex-col gap-3">
          <MotionList animate={!searching}>
            {layout.shown.map((group) => (
              <MotionItem key={group.provider.id}>{renderGroup(group)}</MotionItem>
            ))}
          </MotionList>
          {layout.fold !== null && (
            // The fold stands above the groups it holds, so it stays put while they open and
            // close. They stay mounted while folded (hidden), so a group a keyboard user just
            // moved there can hand focus to the bar. A search shows every match and no bar.
            <Collapsible
              open={!layout.fold.folded}
              onOpenChange={toggleGroupsFolded}
              className="flex flex-col gap-3"
            >
              <CollapsibleTrigger
                ref={foldBarRef}
                data-slot="fold"
                render={
                  <Button variant="ghost" size="sm" className="text-muted-foreground w-full" />
                }
              >
                {S.models.foldedGroups(layout.fold.groups.length)}
                <ChevronDownIcon
                  data-icon="inline-end"
                  className={`motion-chevron ${layout.fold.folded ? "" : "rotate-180"}`}
                />
              </CollapsibleTrigger>
              <CollapsibleContent keepMounted>
                <div className="relative flex flex-col gap-3">
                  <MotionList animate={!searching}>
                    {layout.fold.groups.map((group) => (
                      <MotionItem key={group.provider.id}>{renderGroup(group)}</MotionItem>
                    ))}
                  </MotionList>
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}

      <DialogPresence when={disconnectFor}>
        {(disconnectFor, presence) => (
          <DisconnectConfirm
            host={{ projectId, adopt, setBusy }}
            provider={providerInfo(disconnectFor) ?? userProviderInfo(disconnectFor)}
            busy={busy}
            onClose={() => setDisconnectFor(null)}
            {...presence}
          />
        )}
      </DialogPresence>

      <DialogPresence when={rows && settingsFor !== null ? { rows, settingsFor } : null}>
        {({ rows, settingsFor }, presence) => (
          <ProviderSettingsDialog
            projectId={projectId}
            provider={providerInfo(settingsFor) ?? userProviderInfo(settingsFor)}
            group={providers[settingsFor]}
            rows={rows.filter((r) => r.provider === settingsFor)}
            detectedEnvKeys={envKeysDetected}
            onClose={() => setSettingsFor(null)}
            onSaved={(res) => {
              adopt(res);
              setSettingsFor(null);
              if (res.defaultOffer !== undefined) offerDefault(res.defaultOffer);
            }}
            {...presence}
          />
        )}
      </DialogPresence>

      {/* NOT gated on `rows`, unlike its neighbours. This dialog outlives a table reload: it
          stays open after the key lands to report the outcome, and `reload()` blanks `rows` on
          its first line, so gating it there would unmount it mid-flow — and its mount effect
          opens a NEW authorization, which is how a completed authorization ended up offering
          itself again. `count` is only read while the flow is still running, so a reload's
          momentary absence of rows reads as zero and is never seen. */}
      {projectId &&
        oauthFor !== null &&
        (oauthKeyAuth !== null ? (
          <KeyAuthDialog
            projectId={projectId}
            providerLabel={
              MODEL_PROVIDERS.find((provider) => provider.id === oauthFor)?.label ?? oauthFor
            }
            count={groupKeyUsers(oauthFor)}
            endpoints={oauthKeyAuth.endpoints}
            texts={oauthKeyAuth.texts}
            onClose={() => {
              setOauthFor(null);
              if (keyLanded.current) reload();
              endConnect();
            }}
            onApplied={(_applied, offer) => {
              keyLanded.current = true;
              landedOffer.current = offer;
            }}
          />
        ) : (
          <ModelOAuthDialog
            projectId={projectId}
            provider={MODEL_PROVIDERS.find((p) => p.id === oauthFor) ?? userProviderInfo(oauthFor)}
            count={groupKeyUsers(oauthFor)}
            onClose={() => {
              setOauthFor(null);
              // The reload waits for the dismissal rather than racing the open dialog: the key
              // was written server-side, so the table in hand is stale in exactly one place, and
              // reloading brings the masked key back. Gated on a key having landed, because
              // `reload` also drops this Project's speed results — measurements that cost real API
              // quota and live only in page memory — and a cancelled flow changed nothing.
              if (keyLanded.current) reload();
              endConnect();
            }}
            onApplied={(_applied, offer) => {
              // The dialog stays open and reports the outcome itself (its `done` phase), because
              // the authorization ran in another tab and a toast would be announced to a window
              // nobody is looking at. All this seam does is record what the dismissal has to do:
              // a reload, and the question of the default the key offers.
              keyLanded.current = true;
              landedOffer.current = offer;
            }}
          />
        ))}

      {/* Waits for `rows`: a connect flow's dismissal reloads the table, and the question names
          its models from it. */}
      <DialogPresence
        when={projectId && rows && defaultOffer !== null ? { projectId, rows, defaultOffer } : null}
      >
        {({ projectId, rows, defaultOffer }, presence) => (
          <ConnectDefaultOfferConfirm
            {...presence}
            projectId={projectId}
            offer={defaultOffer}
            rows={rows}
            onClose={() => setDefaultOffer(null)}
            onAccepted={(ref) => {
              setDefaultModel(ref);
              followDefault(ref);
            }}
          />
        )}
      </DialogPresence>

      <DialogPresence when={rows && deleteGroupFor !== null ? { rows, deleteGroupFor } : null}>
        {({ rows, deleteGroupFor }, presence) => (
          <GroupConfirm
            {...presence}
            title={S.models.deleteGroupTitle}
            confirmLabel={S.common.delete}
            destructive
            onClose={() => setDeleteGroupFor(null)}
            onConfirm={() => {
              const target = deleteGroupFor;
              setDeleteGroupFor(null);
              const removed = rows.filter((r) => r.provider === target);
              if (removed.length === 0) return;
              // Same pointer rule as single-model delete: a default/vision reference into the
              // deleted group is dropped, otherwise the server rejects the dangling pair.
              void persist(
                rows.filter((r) => r.provider !== target),
                defaultModel?.provider === target ? undefined : defaultModel,
                visionModel?.provider === target ? undefined : visionModel,
                S.models.groupDeleted(removed.length),
              );
            }}
          >
            {/* Offered on user-defined groups only, whose display info is always synthesized. */}
            {S.models.deleteGroupConfirm(
              userProviderInfo(deleteGroupFor).label,
              rows.filter((r) => r.provider === deleteGroupFor).length,
            )}
          </GroupConfirm>
        )}
      </DialogPresence>

      {/* The add, confirm-first from both entries — the header button and the notice: the
          body is what an add does and leaves alone, over the list of exactly what it adds. */}
      <DialogPresence
        when={presetDelta && syncConfirmOpen && presetHost ? { presetDelta, presetHost } : null}
      >
        {({ presetDelta, presetHost }, presence) => (
          <AddNewModelsConfirm
            {...presence}
            host={presetHost}
            title={S.todo.modelsConfirmTitle(presetDelta.count)}
            items={presetDelta.items}
            busy={syncing}
            setSyncing={setSyncing}
            onClose={() => setSyncConfirmOpen(false)}
          />
        )}
      </DialogPresence>

      {/* Restore defaults: it rewrites every built-in model, so the body says, item by item,
          what goes back to the catalog and what is kept, and that it is final. */}
      <DialogPresence when={restoreOpen && presetHost}>
        {(presetHost, presence) => (
          <RestoreDefaultsConfirm
            {...presence}
            host={presetHost}
            busy={syncing}
            setSyncing={setSyncing}
            onClose={() => setRestoreOpen(false)}
          />
        )}
      </DialogPresence>

      <DialogPresence when={speedFor}>
        {(speedFor, presence) => (
          <GroupConfirm
            {...presence}
            title={S.models.speedTestTitle}
            confirmLabel={S.models.speedTestStart}
            onClose={() => setSpeedFor(null)}
            onConfirm={() => {
              const id = speedFor;
              setSpeedFor(null);
              void runSpeedTest(id);
            }}
          >
            {S.models.speedTestConfirm(rows?.filter((r) => r.provider === speedFor).length ?? 0)}
          </GroupConfirm>
        )}
      </DialogPresence>
      {/* The AI path for what the group import cannot read: a listing page that is not an
          OpenAI-compatible /models endpoint, or a service described in words. The table reloads
          on every mount, so the group the agent adds is there when the page is next visited. */}
      {projectId !== null && (
        <AiCreateModal
          open={aiAddOpen}
          onClose={() => setAiAddOpen(false)}
          title={S.models.aiAddTitle}
          intro={S.models.aiAddIntro}
          placeholder={S.models.aiAddPlaceholder}
          examples={S.models.aiAddExamples.map((example) => ({
            ...example,
            icon: <ProviderMark id={example.key} label={example.key} className="size-5" />,
          }))}
          tail={S.models.aiAddTail(projectId)}
          agents={agents}
        />
      )}

      <DialogPresence when={rows && addGroupOpen ? rows : null}>
        {(rows, presence) => (
          <AddGroupDialog
            projectId={projectId}
            rows={rows}
            onClose={() => setAddGroupOpen(false)}
            onManual={(name) => {
              setAddGroupOpen(false);
              setAddingTo(name);
            }}
            onImport={importGroup}
            {...presence}
          />
        )}
      </DialogPresence>

      <DialogPresence
        when={rows && (addingTo !== null || editingRow) ? { rows, addingTo, editingRow } : null}
      >
        {({ rows, addingTo, editingRow }, presence) => (
          <ModelDialog
            projectId={projectId}
            row={addingTo !== null ? null : (editingRow ?? null)}
            addProvider={addingTo ?? "custom"}
            movedToCustom={editingMovedToCustom}
            atPrice={editingPrice}
            existingRefs={rows.map(rowRef)}
            providers={providers}
            detectedEnvKeys={envKeysDetected}
            currency={currency}
            canEdit={isOwner}
            isDefault={editingRow !== undefined && sameModelRef(rowRef(editingRow), defaultModel)}
            isVisionModel={
              editingRow !== undefined && sameModelRef(rowRef(editingRow), visionModel)
            }
            usage={usageOf(editingRow)}
            usageBusy={toolBindings.busy}
            onClose={closeModelDialog}
            // The dialog stays open, its draft intact, until the write answers; it closes only
            // once the table holds what it sent.
            onSubmit={async (next, action) => {
              const isNew = addingTo !== null;
              let ok: boolean;
              if (action === "use") {
                ok = await useModel(rowRef(next));
              } else if (action === "stopUsing") {
                ok = await stopUsingModel(rowRef(next));
              } else if (action === "remove") {
                // Filter by the **identity as loaded**: rows / pointers are both keyed by the
                // paired reference as loaded. If the user edited identity fields before
                // deleting, next's current reference wouldn't match any row -> nothing gets
                // deleted while it still reports "saved".
                const removed = next.original;
                ok = await persist(
                  rows.filter((r) => !sameModelRef(rowRef(r), removed)),
                  sameModelRef(removed, defaultModel) ? undefined : defaultModel,
                  sameModelRef(removed, visionModel) ? undefined : visionModel,
                );
              } else {
                const nextRows = isNew
                  ? [...rows, next]
                  : rows.map((r) => (sameModelRef(rowRef(r), editing) ? next : r));
                const ptr = nextPointers({
                  editing: isNew ? null : editing,
                  ref: rowRef(next),
                  action,
                  defaultModel,
                  visionModel,
                });
                ok = await persist(nextRows, ptr.defaultModel, ptr.visionModel);
              }
              if (ok) closeModelDialog();
              return ok;
            }}
            {...presence}
          />
        )}
      </DialogPresence>
    </PageFrame>
  );
}

// ---------------------------------------------------------------------------
// Add-group dialog
// ---------------------------------------------------------------------------

/**
 * "Add group" in two modes, chosen under the name field:
 *
 * - **Create only** — the light path: a valid name hands off to that group's add-model
 *   dialog (groups are carried by model entries, so the group appears once the first
 *   model saves; canceling leaves nothing behind).
 * - **Import models** — fills the brand-new group from its endpoint, in the add-model
 *   dialog's field rhythm: API key first, then the base URL with the detect action at its
 *   top-right and the in-field protocol picker as manual override (ProtocolSuffixMenu —
 *   the same one-to-one path menu). Only once a protocol is determined (detected or
 *   picked) does the "fetch model list" action appear; it lists the endpoint
 *   (POST models/list) into a pick list (ImportPickList), every model ticked, and the
 *   action becomes "import N models" (pressed with nothing ticked, it says so). That one hands the
 *   group's connection and the rows of the ticked models to the page for one table PUT: the
 *   base URL, protocol and key are written once, as the group's, and the rows store nothing
 *   of them. The list answers for the key, base URL and protocol it was fetched with: it is
 *   hidden, and the fetch action is back, while any of them differs from those, and it returns
 *   with its ticks once all three match again. The three are locked while a fetch or the save
 *   runs, so a request never answers for values that changed under it.
 *
 *   A listing that comes to nothing — the protocol cannot list, the request fails, or the
 *   list holds no usable id — says why and points below, where it opens a model-ID box (the
 *   manual path, issue #2193): one id per line, checked like listing entries (typedModelIds),
 *   with a connection test on the first id; "add N models" then saves them exactly as an
 *   import would — the group's connection once, the rows bare. The box stays for the life of
 *   the dialog (an edited key, URL or protocol does not clear what was typed), Fetch stays
 *   beside its button for a retry, and a listing that does land hides it while it is shown.
 *
 * Detection failure turns the suffix amber and keeps both ways out usable — pick the
 * protocol by hand, or switch back to create-only. Errors render inside the dialog;
 * nothing persists until a listing succeeded or ids were typed and added. Every verb is pressable
 * (the kit's Forms pattern): pressing one with an empty, refused or taken name — or Fetch with no
 * base URL — says what to type under the field and goes no further; after that the fields are
 * rechecked as they change. Closing the dialog with anything typed asks first; nothing closes it
 * while an import is running.
 */
function AddGroupDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  rows,
  onClose,
  onManual,
  onImport,
}: {
  projectId: string;
  rows: RowState[];
  onClose: () => void;
  /** Create-only confirm: open the add-model dialog for the named group. */
  onManual: (name: string) => void;
  /** Import landing: persist the group's connection and the appended rows, toasting `done`; resolves false when saving failed (the dialog stays open). */
  onImport: (
    nextRows: RowState[],
    name: string,
    connection: ProviderConnectionUpdate,
    done: string,
  ) => Promise<boolean>;
} & DialogPresenceProps) {
  /**
   * What is typed or found: the name, and for an import the key, the base URL and the protocol
   * the import will speak (null until a detection lands or the user picks one), and the model
   * ids typed into the manual box. The mode is how the dialog is used, not something typed, so
   * switching it asks nothing on the way out.
   */
  const form = useFormDraft<{
    name: string;
    apiKey: string;
    baseUrl: string;
    clientType: ProtocolClientType | null;
    typedIds: string;
  }>({ name: "", apiKey: "", baseUrl: "", clientType: null, typedIds: "" });
  const { name, apiKey, baseUrl, clientType, typedIds } = form.draft;
  const [mode, setMode] = useState<"create" | "import">("create");
  const [detecting, setDetecting] = useState(false);
  const [detectFailed, setDetectFailed] = useState(false);
  /** The manual path: opened by the first listing that came to nothing, then kept. */
  const [manualOpen, setManualOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  /** Progress line while list/save runs (null = idle); also gates every action against re-entry. */
  const [importing, setImporting] = useState<string | null>(null);
  /**
   * The fetched listing: the endpoint it answers for, the ids on offer, how many listing entries
   * offered nothing (for the toast), and the ticked ids. The ticks are part of the dialog's form
   * and commit with Import; null until a listing landed.
   */
  const [listing, setListing] = useState<{
    endpoint: string;
    ids: string[];
    dropped: number;
    picked: Set<string>;
  } | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  /** Detection run counter: a manual pick or an edited URL supersedes an in-flight run (same convention as the model dialog). */
  const detectSeq = useRef(0);

  const trimmed = name.trim();
  /**
   * Checked when a verb is pressed (the kit's Forms pattern): Confirm, Fetch or Import; after
   * that, as the fields change.
   */
  const [submitted, setSubmitted] = useState(false);
  /** What is wrong with the name. */
  const nameProblem =
    trimmed === ""
      ? S.models.groupNameRequired
      : !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(trimmed)
        ? S.models.groupNameInvalid
        : MODEL_PROVIDERS.some((p) => p.id === trimmed) || rows.some((r) => r.provider === trimmed)
          ? S.models.groupNameExists
          : null;
  const nameValid = nameProblem === null;
  const nameError = submitted ? nameProblem : null;
  /** Says what is wrong on this render and puts the caret in the first wrong field. */
  const flagWrong = () => {
    setSubmitted(true);
    focusFirstInvalid();
  };

  const confirmCreate = () => {
    if (nameValid) onManual(trimmed);
    else flagWrong();
  };

  const detect = async () => {
    const url = baseUrl.trim();
    setError(null);
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    const seq = ++detectSeq.current;
    setDetecting(true);
    setDetectFailed(false);
    try {
      const key = apiKey.trim();
      const res = await api.detectProtocol(projectId, {
        baseUrl: url,
        ...(key ? { apiKey: key } : {}),
      });
      if (seq !== detectSeq.current) return;
      const detected = res.detected !== undefined ? protocolSelectorValue(res.detected) : null;
      if (detected !== null) {
        form.patch({ clientType: detected });
        const name = S.models.protocolNames[detected] ?? detected;
        // The protocol may have answered on a tidied-up form of the URL (a `/v1` added or
        // dropped, a pasted endpoint path removed); the import must speak to that one, so
        // the field takes it and the toast says so.
        if (res.baseUrl !== undefined && res.baseUrl !== url) {
          form.patch({ baseUrl: res.baseUrl });
          toastSuccess(S.models.detectedProtocolAndUrl(name, res.baseUrl));
        } else {
          toastSuccess(S.models.detectedProtocol(name));
        }
      } else {
        setDetectFailed(true);
        // Same condition the model dialog reports, so it gets the same sentence.
        setError(
          toldNode(S.models.detectFailedBody, {
            what: "protocol detection found no protocol the endpoint serves",
            detail: null,
          }),
        );
      }
    } catch (e) {
      if (seq !== detectSeq.current) return;
      setDetectFailed(true);
      setError(failureNode(e, { what: "protocol detection failed" }));
    } finally {
      if (seq === detectSeq.current) setDetecting(false);
    }
  };

  const pickProtocol = (t: ProtocolClientType) => {
    detectSeq.current++;
    setDetecting(false);
    setDetectFailed(false);
    setError(null);
    form.patch({ clientType: t });
  };

  /** The endpoint a listing answers for: the key, base URL and protocol as they would be sent. */
  const endpointOf = (url: string, protocol: string, key: string) =>
    JSON.stringify([url, protocol, key]);
  /** The listing on screen: only while the fields still name the endpoint it came from. */
  const list =
    listing !== null &&
    clientType !== null &&
    listing.endpoint === endpointOf(baseUrl.trim(), clientType, apiKey.trim())
      ? listing
      : null;

  const fetchList = async () => {
    // Always pressable (the kit's Forms pattern): a missing name, base URL or protocol is said
    // under its field, and the caret goes to the first of them.
    if (!nameValid || baseUrl.trim() === "" || clientType === null) return flagWrong();
    const url = baseUrl.trim();
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    setError(null);
    setImporting(S.models.groupImportListing);
    try {
      const key = apiKey.trim();
      const listed = await api.listEndpointModels(projectId, {
        baseUrl: url,
        clientType,
        ...(key ? { apiKey: key } : {}),
      });
      // Each way the listing comes to nothing opens the model-ID box, and its words point there.
      if (!listed.ok || !listed.models) {
        setManualOpen(true);
        setError(
          listed.unsupported
            ? S.models.groupImportUnsupported
            : toldNode(S.models.groupImportFailed(listed.message ?? null), {
                what: "an endpoint's model list could not be read",
                detail: listed.message ?? null,
              }),
        );
        return;
      }
      const { ids, dropped } = pickableModelIds(listed.models);
      if (ids.length === 0) {
        setManualOpen(true);
        setError(S.models.groupImportEmpty);
        return;
      }
      setListing({
        endpoint: endpointOf(url, clientType, key),
        ids,
        dropped,
        picked: new Set(ids),
      });
    } catch (e) {
      setManualOpen(true);
      setError(
        failureNode(e, {
          what: "an endpoint's model list could not be read",
          text: S.models.groupImportFailed(apiErrorText(e)),
        }),
      );
    } finally {
      setImporting(null);
    }
  };

  const runImport = async () => {
    if (clientType === null || list === null) return;
    setSubmitted(true);
    if (!nameValid) return flagWrong();
    if (list.picked.size === 0) return;
    const n = trimmed;
    const chosen = list.ids.filter((id) => list.picked.has(id));
    const built = buildImportedRows(rows, n, chosen);
    setError(null);
    setImporting(S.models.groupImportSaving(built.added));
    try {
      await onImport(
        [...rows, ...built.rows],
        n,
        groupImportConnection({ baseUrl: baseUrl.trim(), clientType, apiKey: apiKey.trim() }),
        S.models.groupImported(built.added, list.dropped + built.skipped),
      );
    } catch (e) {
      setError(failureNode(e, { what: "a model group could not be imported" }));
    } finally {
      setImporting(null);
    }
  };

  /** The ids in the model-ID box, each once and usable (typedModelIds). */
  const typed = typedModelIds(typedIds);

  /** The manual path's save: the typed ids become the same bare rows an import writes. */
  const runManual = async () => {
    const url = baseUrl.trim();
    // Always pressable like Fetch beside it: a missing name, base URL or protocol is said under
    // its field.
    if (!nameValid || baseUrl.trim() === "" || clientType === null) return flagWrong();
    if (typed.ids.length === 0) return;
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    const built = buildImportedRows(rows, trimmed, typed.ids);
    setError(null);
    setImporting(S.models.groupManualSaving(built.added));
    try {
      await onImport(
        [...rows, ...built.rows],
        trimmed,
        groupImportConnection({ baseUrl: url, clientType, apiKey: apiKey.trim() }),
        S.models.groupManualAdded(built.added, typed.dropped + built.skipped),
      );
    } catch (e) {
      setError(failureNode(e, { what: "a model group could not be created from typed ids" }));
    } finally {
      setImporting(null);
    }
  };

  /**
   * The manual path's connection test, on the first typed id, against the dialog's endpoint as
   * typed (POST models/test takes a model not yet saved from the request alone). Said in a toast
   * naming that id, like the model dialog's test.
   */
  const runManualTest = async () => {
    const modelId = typed.ids[0];
    const url = baseUrl.trim();
    if (modelId === undefined || clientType === null) return;
    if (!detectableBaseUrl(url)) {
      setError(S.models.groupImportNeedUrl);
      return;
    }
    setTesting(true);
    const failed = (message: string, err?: unknown) => {
      const text = S.models.groupManualTestFailed(modelId, message);
      if (err !== undefined) toastApiError(err, { text, what: "a model test failed" });
      else {
        toastFailure(
          toldFailure(text, {
            what: "a model test failed",
            facts: [["Model", `${trimmed}/${modelId}`]],
            detail: message === "" ? null : message,
          }),
        );
      }
    };
    try {
      const key = apiKey.trim();
      const res = await api.testModel(projectId, {
        provider: trimmed,
        modelId,
        baseUrl: url,
        clientType,
        ...(key ? { apiKey: key } : {}),
      });
      if (res.ok) toastSuccess(S.models.groupManualTestOk(modelId, res.latencyMs ?? 0));
      else failed(res.message ?? "");
    } catch (e) {
      failed(apiErrorText(e), e);
    } finally {
      setTesting(false);
    }
  };

  const busy = importing !== null;
  /**
   * An import needs an endpoint: a blank base URL holds Detect (its tooltip says why), and is
   * said under the field once Fetch was pressed.
   */
  const baseUrlMissing = baseUrl.trim() === "";
  /** What the base URL field lacks for a fetch: the URL itself, then the protocol it speaks. */
  const urlProblem = baseUrlMissing
    ? S.models.baseUrlRequired
    : clientType === null
      ? S.models.groupImportProtocolRequired
      : null;
  const baseUrlError = submitted ? urlProblem : null;
  /** Import pressed with nothing ticked. */
  const pickError =
    submitted && list !== null && list.picked.size === 0 ? S.models.groupImportPickNone : null;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const suffixLabel =
    clientType === null ? S.models.protocolUnset : protocolPathForModel(trimmed, clientType);

  const ids = useId();
  const nameId = `${ids}-name`;
  const keyId = `${ids}-key`;
  const urlId = `${ids}-url`;
  const nameUnder = `${ids}-name-under`;
  const urlUnder = `${ids}-url-under`;
  const keyUnder = `${ids}-key-under`;
  const idsId = `${ids}-ids`;
  const idsUnder = `${ids}-ids-under`;

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      {/* The group settings' width: the group's base URL and its protocol path read whole.
          Anchored at the top: the import segment is taller, and switching must not move the
          segmented control under the pointer. */}
      <DialogContent className="sm:max-w-3xl" placement="top">
        <DialogHeader>
          <DialogTitle>{S.models.addGroupTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === "create") confirmCreate();
          }}
        >
          <DialogBody>
            <FieldGroup>
              <Field data-invalid={nameError !== null || undefined}>
                <FieldLabel htmlFor={nameId} info={S.models.addGroupDesc}>
                  {S.models.groupNameLabel}
                </FieldLabel>
                <Input
                  id={nameId}
                  required
                  value={name}
                  aria-invalid={nameError !== null || undefined}
                  aria-describedby={nameUnder}
                  onChange={(e) => form.patch({ name: e.target.value })}
                  className="font-mono"
                  autoComplete="off"
                  autoFocus
                />
                {nameError !== null ? (
                  <FieldError id={nameUnder}>{nameError}</FieldError>
                ) : (
                  <FieldDescription id={nameUnder}>{S.models.groupNameHint}</FieldDescription>
                )}
              </Field>
              <Segmented
                value={mode}
                onValueChange={(next) => {
                  // Each segment is checked by its own verb: a Confirm pressed on one says
                  // nothing about the other's fields.
                  setMode(next === "import" ? "import" : "create");
                  setSubmitted(false);
                  setError(null);
                }}
                aria-label={S.models.groupModeLabel}
                className="w-full"
              >
                <SegmentedItem value="create">{S.models.groupModeCreate}</SegmentedItem>
                <SegmentedItem value="import">{S.models.groupModeImport}</SegmentedItem>
              </Segmented>
              {mode === "import" && (
                <>
                  <Field>
                    <FieldLabel htmlFor={keyId}>{S.models.apiKey}</FieldLabel>
                    <PasswordInput
                      id={keyId}
                      value={apiKey}
                      // Locked while a fetch or save runs, like the base URL: the request speaks
                      // with this key, and the list it brings back answers for it.
                      disabled={busy}
                      onChange={(e) => {
                        form.patch({ apiKey: e.target.value });
                        setError(null);
                      }}
                      className="font-mono"
                      autoComplete="off"
                      aria-describedby={keyUnder}
                    />
                    <FieldDescription id={keyUnder}>{S.models.groupImportKeyHint}</FieldDescription>
                  </Field>
                  {/* The base URL with Detect beside its label and the protocol as the field's
                    end — the model dialog's idiom, so the two flows read as one. */}
                  <Field data-invalid={baseUrlError !== null || undefined}>
                    <div className="flex items-baseline justify-between gap-2">
                      <FieldLabel htmlFor={urlId}>{S.models.baseUrl}</FieldLabel>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              // Disabled but still hoverable and focusable: the tooltip says why.
                              disabled={busy || baseUrlMissing || detecting}
                              focusableWhenDisabled
                              onClick={() => void detect()}
                            />
                          }
                        >
                          {detecting && <Spinner />}
                          {detecting ? S.models.detecting : S.models.detectProtocol}
                        </TooltipTrigger>
                        <TooltipContent>
                          {baseUrlMissing
                            ? S.models.detectNeedsBaseUrl
                            : S.models.detectProtocolHint}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <InputGroup>
                      <InputGroupInput
                        id={urlId}
                        required
                        value={baseUrl}
                        disabled={busy}
                        aria-invalid={baseUrlError !== null || undefined}
                        aria-describedby={urlUnder}
                        onChange={(e) => {
                          // An edited URL retires the previous verdict: protocol and failure tone
                          // both described the old endpoint.
                          detectSeq.current++;
                          setDetecting(false);
                          setDetectFailed(false);
                          setError(null);
                          form.patch({ baseUrl: e.target.value });
                        }}
                        className="font-mono"
                        placeholder={S.models.baseUrlExample}
                      />
                      <InputGroupAddon align="inline-end">
                        <ProtocolSuffixMenu
                          value={clientType}
                          path={suffixLabel}
                          detecting={detecting}
                          tone={detectFailed ? "warn" : null}
                          disabled={busy}
                          onPick={pickProtocol}
                        />
                      </InputGroupAddon>
                    </InputGroup>
                    {baseUrlError !== null ? (
                      <FieldError id={urlUnder}>{baseUrlError}</FieldError>
                    ) : (
                      <FieldDescription id={urlUnder}>
                        {S.models.groupImportUrlHint}
                      </FieldDescription>
                    )}
                  </Field>
                  {list !== null && (
                    <ImportPickList
                      ids={list.ids}
                      picked={list.picked}
                      disabled={busy}
                      onChange={(picked) => setListing({ ...list, picked })}
                    />
                  )}
                  <FieldError>{pickError}</FieldError>
                  {importing !== null && (
                    <p role="status" className="flex items-center gap-2 text-muted-foreground">
                      <Spinner />
                      {importing}
                    </p>
                  )}
                </>
              )}
              {error !== null && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {/* The manual path, under the failed listing's words that point down to it: one model
                  id per line, with the connection test on the first id beside its label. */}
              {mode === "import" && list === null && manualOpen && (
                <Field>
                  <div className="flex items-baseline justify-between gap-2">
                    <FieldLabel htmlFor={idsId}>{S.models.groupManualIds}</FieldLabel>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      disabled={busy || testing || baseUrlMissing || typed.ids.length === 0}
                      onClick={() => void runManualTest()}
                    >
                      {testing && <Spinner />}
                      {testing ? S.models.testing : S.models.testConnection}
                    </Button>
                  </div>
                  <Textarea
                    id={idsId}
                    rows={4}
                    value={typedIds}
                    disabled={busy}
                    aria-describedby={idsUnder}
                    onChange={(e) => form.patch({ typedIds: e.target.value })}
                    className="font-mono"
                  />
                  <FieldDescription id={idsUnder}>{S.models.groupManualHint}</FieldDescription>
                </Field>
              )}
            </FieldGroup>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {mode === "create" ? (
              // Always pressable: pressing it says what is missing (the kit's Forms pattern).
              <Button type="submit">{S.common.confirm}</Button>
            ) : // Fetch the list first, always pressable: with no base URL or no protocol yet it
            // says so under the field. Once the list is on screen, import what is ticked.
            // Once a listing came to nothing, the typed ids are what the dialog saves, and Fetch
            // stays beside that action as a retry.
            list === null ? (
              manualOpen ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void fetchList()}
                  >
                    {S.models.groupImportFetch}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy || typed.ids.length === 0}
                    onClick={() => void runManual()}
                  >
                    {busy && <Spinner />}
                    {S.models.groupManualAdd(typed.ids.length)}
                  </Button>
                </>
              ) : (
                <Button type="button" disabled={busy} onClick={() => void fetchList()}>
                  {busy && <Spinner />}
                  {S.models.groupImportFetch}
                </Button>
              )
            ) : (
              <Button
                type="button"
                disabled={busy}
                // Fetch and Import are one button in one place, and the list lands within a
                // double-click: the second click of a double-click on Fetch must not import.
                // A keyboard press reports detail 0 and a single click 1.
                onClick={(e) => {
                  if (e.detail <= 1) void runImport();
                }}
              >
                {busy && <Spinner />}
                {S.models.groupImportPicked(list.picked.size)}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Model card
// ---------------------------------------------------------------------------

/**
 * Card: a kit `EntityCard`. The title is the card's button — it stretches over the whole card
 * and opens the config dialog (the model homepage link lives in there) — with the lifetime Token
 * spend on its right; the standing marks as `Badge`s; context, pricing and key status on one
 * `MetaLine` pinned to the card's bottom edge, so a row of cards reads its facts on one line
 * whatever marks each carries: the context window first on every card (or that it is unknown),
 * then the input and output price by name (all three buckets and the unit are the item's hover),
 * then the key; the group speed-test readings (TTFT / TPS, tone-coloured) at its end. A row whose
 * model id its group cannot route adds a warning with its own action, which sits above the
 * stretched title so a press is its alone.
 */
export function ModelCard({
  row,
  group,
  currency,
  isDefault,
  isVisionModel,
  speed,
  usedTokens,
  hourTick,
  onOpen,
  inUse,
  onMoveToCustom,
}: {
  row: RowState;
  /** The row's group's stored connection: what its blank fields follow. */
  group?: ProviderConnectionDto | undefined;
  currency: Currency;
  isDefault: boolean;
  isVisionModel: boolean;
  speed?: SpeedResult | "pending";
  /** Lifetime Tokens spent on this model; absent for a model that has never run. */
  usedTokens?: number;
  /** Bumped on the hour (see useHourTick): the cue to re-read a time-of-day price. */
  hourTick: number;
  onOpen: () => void;
  /** The bindings this model is chosen for, by name: its In use tag and the tag's hover. */
  inUse?: readonly string[];
  /** Opens the config dialog with this row already moved to the custom group; absent for a member, who cannot write the config. */
  onMoveToCustom?: () => void;
}) {
  /**
   * A stored entry that sits in a vendor group under an id MMSP cannot place, judged on the
   * protocol it is actually used with (its own, else its group's). Saving one is refused now,
   * so this can only be a row that predates that rule — it stays in the config untouched, and
   * the card is where its owner finds out, because every other sign of it arrives as a failed
   * request minutes into a conversation.
   */
  const fix = unroutableFix(
    row.provider,
    row.modelId,
    row.clientType.trim() ||
      (inheritedConnection(row.provider, row.modelId, group).clientType ?? ""),
  );
  /** Where an inherited key comes from (the group, or the environment), as the key's hover note. */
  const keyNote = keyStatusNote(row, group);
  const keyMasked = rowKey(row, group).masked !== undefined;
  const priced = row.cacheRead || row.cacheWrite || row.output;
  /**
   * What is taken off this row's list price right now: its running promotion, its live
   * off-peak tier, or both. `discountedPrice` returns nothing for a row with neither — no
   * promotion, and a schedule that is inside its peak windows or on a price edited away from
   * the catalog's peak price.
   *
   * `hourTick` is in the dependency list for the schedule: a scheduled row's price changes on
   * the hour with nobody touching the page, and a card left open would otherwise keep printing
   * a rate that stopped applying.
   */
  const discount = useMemo(() => discountedPrice(row), [row, hourTick]);
  // The buckets to print: what the seller bills right now. The stored numbers are the list
  // price, so they differ whenever a discount applies.
  const shownPrice = discount
    ? discount.billed
    : {
        cacheRead: Number(row.cacheRead || "0"),
        cacheWrite: Number(row.cacheWrite || "0"),
        output: Number(row.output || "0"),
        ...row.modalityPrices,
      };
  // Each bucket as MMSP's model page prints it: a slot showing a modality's price where its text
  // price is 0, per call for a tool price (card-price.ts); the note lists the modality prices
  // where it adds to the line.
  const priceText = (bucket: "cacheRead" | "cacheWrite" | "output") =>
    cardPriceText(cardPriceSlot(shownPrice, bucket), currency);
  const modalityNote =
    row.modalityPrices !== undefined ? cardPriceNote(shownPrice, currency) : undefined;
  /** Every standing mark this row carries (model-tags.ts, shared with the model picker's rows). */
  const tags = modelTags({
    isDefault,
    ...(inUse !== undefined ? { inUse } : {}),
    // A tool model's image input is no chat capability: no "vision" tag on it.
    vision: row.vision && row.chatEligible !== false,
    audio: row.audioInput === true && row.chatEligible !== false,
    isVisionModel,
    fastMode: row.fastMode,
    free: isFreeModel(row),
    discount,
  });
  /** A mark's tone as the kit's badge variant (the model picker's mapping). */
  // Marks name what a model is, can do or costs, never a state: neutral, the Project's own
  // choices (default, in use) filled, the rest outlined.
  const tagVariant = (tone: (typeof tags)[number]["tone"]) =>
    tone === "info" ? ("secondary" as const) : ("outline" as const);
  /** A speed reading's tone, on its icon: the figure stays quiet ink, readable in every tone. */
  const toneText: Record<SpeedTone, string> = {
    green: "text-success",
    yellow: "text-warning",
    red: "text-destructive",
  };
  // For a word with a hover note: under the card's stretched title the pointer never reaches it and
  // the note never shows. Positioned, and after the title in the card, it lies over it; a press
  // there still opens the card, from the title, where the focus is again once the card closes.
  const titleRef = useRef<HTMLButtonElement>(null);
  const noted = {
    className: "relative cursor-default",
    onClick: () => {
      titleRef.current?.focus({ preventScroll: true });
      onOpen();
    },
  };
  /** A reading with its hover note; the note is also spoken, after the reading. */
  const reading = (note: string, body: ReactNode, className = "") => (
    <Tooltip>
      <TooltipTrigger
        {...noted}
        render={<span className={`flex shrink-0 items-center gap-1 text-xs ${className}`} />}
      >
        {body}
        <span className="sr-only">, {note}</span>
      </TooltipTrigger>
      <TooltipContent>{note}</TooltipContent>
    </Tooltip>
  );

  const speedReadings =
    speed === "pending" ? (
      <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs">
        <Spinner />
        {S.models.speedPending}
      </span>
    ) : speed?.skipped !== undefined ? (
      reading(speed.skipped, S.models.speedSkipped, "text-muted-foreground")
    ) : speed?.ok && row.chatEligible === false && speed.latencyMs !== undefined ? (
      // A tool model is not chatted with: one reading, how long its request took, in the plain
      // ink (what is fast differs by job, so no colour grades it).
      reading(
        S.models.latencyTitle,
        <>
          <ClockIcon className="size-3" />
          {formatLatency(speed.latencyMs)}
        </>,
        "text-muted-foreground font-medium",
      )
    ) : speed ? (
      speed.ok ? (
        <span className="flex shrink-0 items-center gap-2 font-medium">
          {speed.ttftMs !== undefined &&
            reading(
              S.models.ttftTitle,
              <>
                <ClockIcon className={cn("size-3", toneText[ttftTone(speed.ttftMs)])} />
                {Math.round(speed.ttftMs)}ms
              </>,
              "text-muted-foreground",
            )}
          {speed.tps !== undefined &&
            reading(
              S.models.tpsTitle,
              <>
                <ZapIcon className={cn("size-3", toneText[tpsTone(speed.tps)])} />
                {speed.tps} tok/s
              </>,
              "text-muted-foreground",
            )}
        </span>
      ) : (
        reading(
          speed.message ?? S.models.speedFailed,
          S.models.speedFailed,
          "text-destructive font-medium",
        )
      )
    ) : null;

  return (
    <ThingMenu
      getItems={() => [
        {
          id: "open",
          label: S.common.open,
          icon: <SlidersHorizontalIcon />,
          group: "open",
          hotkey: MENU_KEY.open,
          onSelect: onOpen,
        },
        {
          id: "copy-id",
          label: S.models.copyModelId,
          icon: <CopyIcon />,
          group: "copy",
          hotkey: MENU_KEY.copy,
          onSelect: () => void copyAndSay(row.modelId),
        },
      ]}
      render={<EntityCard data-model={`${row.provider}/${row.modelId}`} />}
    >
      <EntityCardContent className="gap-1 self-stretch">
        <div className="flex min-w-0 items-baseline gap-2">
          <ModelMark
            provider={row.provider}
            modelId={row.modelId}
            name={modelLabelOf(row.displayName, row.modelId)}
            className="self-center"
          />
          <EntityCardTitle
            className="min-w-0 flex-1 text-left"
            render={<button ref={titleRef} type="button" onClick={onOpen} />}
          >
            {modelLabelOf(row.displayName, row.modelId)}
          </EntityCardTitle>
          {/* What this model has spent over its whole life: context for a name you are scanning
              past, so it is muted. A model that has never run shows nothing rather than a zero,
              which would read as a measurement instead of an absence. */}
          {usedTokens !== undefined &&
            usedTokens > 0 &&
            reading(
              S.models.usedTokensTitle,
              S.models.usedTokens(formatTokenCount(usedTokens)),
              "text-muted-foreground tabular-nums",
            )}
        </div>
        {tags.length > 0 && (
          <EntityCardFooter className="mt-0.5">
            {tags.map((tag) =>
              tag.title !== undefined ? (
                <Tooltip key={tag.key}>
                  <TooltipTrigger {...noted} render={<Badge variant={tagVariant(tag.tone)} />}>
                    {tag.label}
                  </TooltipTrigger>
                  <TooltipContent>{tag.title}</TooltipContent>
                </Tooltip>
              ) : (
                <Badge key={tag.key} variant={tagVariant(tag.tone)}>
                  {tag.label}
                </Badge>
              ),
            )}
          </EntityCardFooter>
        )}
        {/* The facts take the flexible space; the speed readings keep their own slot at the end
            so the numbers never wrap or get pushed out. */}
        <div className="mt-auto flex min-w-0 items-center gap-2 pt-1">
          {/* A masked key is atomic: it never end-cuts into a second ellipsis. The line wraps to
              a hidden second row instead, so when the readings need its room the key drops
              whole. A text status ("not configured") stays the end-cut last item. */}
          <MetaLine className={keyMasked ? "h-lh min-w-0 flex-1 flex-wrap" : "min-w-0 flex-1"}>
            <MetaLineItem data-fact="context">
              {row.contextWindow
                ? S.models.cardContext(formatTokenCount(Number(row.contextWindow)))
                : S.models.cardContextUnknown}
            </MetaLineItem>
            {/* One price, the one billed right now: input (a cache miss) and output by name; the
                cache-hit price and the unit are the item's hover. */}
            {priced && (
              <MetaLineItem data-fact="price">
                <Tooltip>
                  <TooltipTrigger {...noted} render={<span />}>
                    {S.models.cardPrice(priceText("cacheWrite"), priceText("output"))}
                  </TooltipTrigger>
                  {/* The three buckets in full, then the modality prices where they add to it. */}
                  <TooltipContent className="whitespace-pre-line">
                    {S.models.cardPriceTitle(
                      priceText("cacheRead"),
                      priceText("cacheWrite"),
                      priceText("output"),
                    )}
                    {modalityNote !== undefined && `\n${modalityNote}`}
                  </TooltipContent>
                </Tooltip>
              </MetaLineItem>
            )}
            {/* The mask of the key the model is used with — its own, its group's or a detected
                env fallback's — or "not configured". Where an inherited key comes from is a
                detail: it is the item's hover title. */}
            <MetaLineItem data-fact="key" className={keyMasked ? "last:shrink-0" : undefined}>
              {keyNote === undefined ? (
                keyStatusText(row, group)
              ) : (
                <Tooltip>
                  <TooltipTrigger {...noted} render={<span />}>
                    {keyStatusText(row, group)}
                  </TooltipTrigger>
                  <TooltipContent>{keyNote}</TooltipContent>
                </Tooltip>
              )}
            </MetaLineItem>
          </MetaLine>
          {speedReadings}
        </div>
        {/* The routing warning and its way out (see unroutableFix): the move the config dialog's
            own button performs, so the owner lands where the problem is fixed. */}
        {fix !== null && (
          <EntityCardActions className="mt-2 w-full flex-nowrap items-start gap-2 border-t pt-2 text-xs">
            <TriangleAlertIcon className="text-warning mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{S.models.vendorRowUnroutable}</span>
            {onMoveToCustom && (
              <Button size="xs" variant="outline" onClick={onMoveToCustom}>
                {S.models.moveToCustomGroup}
              </Button>
            )}
          </EntityCardActions>
        )}
      </EntityCardContent>
    </ThingMenu>
  );
}

// ---------------------------------------------------------------------------
// Config dialog (shared by editing an existing model / adding a custom model)
// ---------------------------------------------------------------------------

type DialogAction = "save" | "setDefault" | "setVisionModel" | "use" | "stopUsing" | "remove";

/**
 * Confirmation text per action (S is a live runtime binding, must be read at render time, not
 * frozen at module scope). A save is confirmed only when it cancels the row's running
 * promotion — the one thing it destroys besides the fields it writes; an ordinary save writes
 * at once.
 */
const CONFIRM_TITLE: Record<DialogAction, () => string> = {
  save: () => S.models.confirmCancelPromotionTitle,
  setDefault: () => S.models.confirmDefaultTitle,
  setVisionModel: () => S.models.confirmVisionModelTitle,
  use: () => S.models.useModel,
  // Never asked (it only takes the model off its own assignments); kept for the record's shape.
  stopUsing: () => S.models.stopUsing,
  remove: () => S.models.confirmDeleteTitle,
};
const CONFIRM_BODY: Record<
  DialogAction,
  (name: string, promotionPct: number, operations: readonly string[]) => string
> = {
  save: (n, pct) => S.models.confirmCancelPromotion(n, pct),
  setDefault: (n) => S.models.confirmDefault(n),
  setVisionModel: (n) => S.models.confirmVisionModel(n),
  use: (n, _pct, operations) => S.models.confirmUse(n, operations),
  stopUsing: (_n, _pct, operations) => S.models.stopUsingHint(operations),
  remove: (n) => S.models.confirmDelete(n),
};

/** A draft as a save sends it, for telling a real edit from typing the stored value back. */
const trimmedRow = (row: RowState): RowState =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === "string" ? value.trim() : value,
    ]),
  ) as unknown as RowState;

function ModelDialog({
  open = true,
  onOpenChangeComplete,
  projectId,
  row,
  addProvider,
  movedToCustom,
  atPrice,
  existingRefs,
  providers,
  detectedEnvKeys,
  currency,
  canEdit,
  isDefault,
  isVisionModel,
  usage,
  usageBusy,
  onClose,
  onSubmit,
}: {
  projectId: string;
  row: RowState | null;
  /** Target group for add mode (row is null): the group of the header entry point / falls back to custom when empty. */
  addProvider: string;
  /** Edit mode: open with the row already moved into the custom group (a card's "move to custom group" action). */
  movedToCustom: boolean;
  /** Edit mode: open with the details unfolded and the cursor in the first price. */
  atPrice: boolean;
  existingRefs: ModelRefDto[];
  /** Every group's stored connection: what the form's blank fields follow, shown as placeholders. */
  providers: ProviderConnections;
  /** Env-fallback variables the server reported a value for (see detectedEnvKeys): the only ones the key hint may promise. */
  detectedEnvKeys: ReadonlySet<string>;
  currency: Currency;
  canEdit: boolean;
  isDefault: boolean;
  isVisionModel: boolean;
  /** The bindings the saved model can serve (default-models.tsx), each marked when it is chosen. */
  usage: readonly UsageTarget[];
  /** A binding write is in flight. */
  usageBusy: boolean;
  onClose: () => void;
  /** Writes the row; resolves with whether it landed (the host closes the dialog when it did). */
  onSubmit: (row: RowState, action: DialogAction) => Promise<boolean>;
} & DialogPresenceProps) {
  // What the dialog opens on, and what a close compares the draft with: the stored row, the row
  // already moved into the custom group when the dialog was opened to make that move, or a blank
  // model. Pricing input is displayed/entered in the current currency; converted back to USD
  // storage on submit (RowState always stores USD).
  const [opening] = useState<RowState>(() => {
    if (row) {
      return {
        ...row,
        cacheRead: usdToInput(row.cacheRead, currency),
        cacheWrite: usdToInput(row.cacheWrite, currency),
        output: usdToInput(row.output, currency),
        modalityInputs: modalityInputsOf(row.modalityPrices, (usd) => usdToInput(usd, currency)),
        // Opened from a card's "move to custom group": the same edit the dialog's own button
        // makes, applied before the form is first painted so the user arrives at the protocol
        // control instead of having to find the move again in here.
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
    // New model: the base URL, the key and the protocol start blank, and blank means "follow
    // the group" — the endpoint, protocol and key its `[providers.<id>]` table holds (a new
    // Project writes a gateway's there). The fields say so in their placeholders, and typing
    // into one makes it this model's own. A custom / user-defined group with nothing to inherit
    // leaves the protocol to detection or a manual pick. provider keeps the entry point's
    // original value (a user-defined group must not collapse into custom), stored as a separate
    // field from model_id, with no concatenation on save.
    //
    // A first-party vendor group cannot be reached here at all: it carries the built-in
    // catalog and nothing else, so no entry point opens this dialog on one (the group
    // headers drop the action, the empty state opens custom, and a new group's name may not
    // collide with a built-in id).
    return {
      provider: addProvider,
      modelId: "",
      original: null,
      // A new custom model claims no vision support until it is detected or switched on by
      // hand (per maintainer). A model added to a gateway or vLLM keeps the optimistic default.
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
  });
  const draft = useFormDraft(opening, { normalize: trimmedRow });
  // Detected answers only apply to this route. Keep manual choices in the draft so changing
  // the connection can drop the answers without losing the user's own settings.
  type InputKind = "vision" | "audioInput";
  const [detectedInputs, setDetectedInputs] = useState<Partial<Record<InputKind, boolean>> | null>(
    null,
  );
  const form = { ...draft.draft, ...detectedInputs };
  /**
   * The Details fold (model-dialog-details.tsx): closed whenever the dialog opens, never
   * remembered. A wrong field inside it opens it.
   */
  const [detailsOpen, setDetailsOpen] = useState(atPrice);
  /** The "Price by modality" fold: open from the start when the row has such prices, so none is hidden. */
  const [modalityOpen, setModalityOpen] = useState(() => hasModalityInput(opening.modalityInputs));
  /** Connectivity test in progress. */
  const [testing, setTesting] = useState(false);
  /** The write is in flight (its protocol probe included): the dialog waits for its answer. */
  const [saving, setSaving] = useState(false);
  /**
   * Action pending confirmation: set as default / set as vision proxy model / delete, and a
   * save that would cancel the row's running promotion. An ordinary save is not confirmed.
   */
  const [confirming, setConfirming] = useState<DialogAction | null>(null);
  /** Fast mode is being switched ON and awaits the premium-billing warning's confirmation. */
  const [confirmingFastMode, setConfirmingFastMode] = useState(false);
  /** Protocol detection in progress (custom / user-defined groups only). */
  const [detecting, setDetecting] = useState(false);
  /**
   * Whether the last detection run came back empty, purely to tint the suffix trigger
   * amber. That tint is the control's own appearance, not a message occupying the form —
   * the wording of both outcomes lives in a toast. It is deliberately the only trace left:
   * a hit needs none, because the suffix then shows the protocol it applied.
   */
  const [detectFailed, setDetectFailed] = useState(false);
  /**
   * Monotonic run counter: each detection captures it and only the newest run may apply
   * its result — a manual protocol pick or a re-run supersedes anything still in flight.
   */
  const detectSeq = useRef(0);
  /**
   * The run currently in flight, so a second trigger joins it instead of starting a rival
   * probe: clicking Detect while the save path is already probing (or vice versa) must not
   * double-fire, and the save path needs the SAME run's verdict to decide whether to go on.
   */
  const detectInFlight = useRef<Promise<DetectOutcome | null> | null>(null);
  const [detectingInput, setDetectingInput] = useState<InputKind | null>(null);
  const inputProbe = useRef<ModelVisionDetectRequest | null>(null);
  const isNew = row === null;
  const preset = row !== null && isPreset(row);
  /** The loaded row's running promotion, explained under the price fields. */
  const promotion = fractionOff(row?.discount);
  /**
   * The draft's group's stored connection, and what a blank field of this draft follows: the
   * group's table and nothing else. The draft's own base URL decides whether the group's key
   * reaches it (a base URL on another origin than the group's endpoint gets none).
   */
  const group = providers[form.provider];
  const inherited = inheritedConnection(form.provider, form.modelId, group, form.baseUrl);
  /** The protocol the draft is used with: its own, else the inherited one ("" = routed by id). */
  const effectiveClientType = form.clientType.trim() || inherited.clientType || "";

  // Read from the live form, not the saved row, so editing the upstream id, the protocol or
  // the base URL updates the answer as it is typed.
  const { protocol: fastProtocol, show: showFastMode } = fastModeState(form, inherited);

  const probeClientType = protocolForPersist(form.provider, form.clientType, inherited);
  // A paid probe belongs to the connection that started it. Retire it on edits or close,
  // even if the user later puts the old values back or starts another probe.
  useLayoutEffect(() => {
    setDetectingInput(null);
    return () => {
      inputProbe.current = null;
    };
  }, [
    projectId,
    group,
    form.provider,
    form.modelId,
    probeClientType,
    form.baseUrl,
    form.apiKeyInput,
    form.clearApiKey,
  ]);

  const set = (patch: Partial<RowState>) => {
    if (
      "modelId" in patch ||
      "provider" in patch ||
      "clientType" in patch ||
      "baseUrl" in patch ||
      "apiKeyInput" in patch ||
      "clearApiKey" in patch
    ) {
      setDetectedInputs(null);
    }
    draft.patch(patch);
  };

  // The thinking levels the pickers list come from the connection the row is SAVED with: the
  // server derived them for it. While the id, group, protocol or base URL differ from that (a new
  // model, or an unsaved edit) there is nothing to choose from yet, and the field says to save.
  const savedConnection =
    !isNew &&
    form.provider === opening.provider &&
    form.modelId.trim() === opening.modelId.trim() &&
    form.clientType.trim() === opening.clientType.trim() &&
    form.baseUrl.trim() === opening.baseUrl.trim();
  const showAudio = savedConnection && opening.audioInput && opening.chatEligible !== false;
  const derivedThinking = savedConnection ? (opening.thinking?.derived ?? []) : [];
  // A row its override opts in to its client's thinking parameter (a custom Chat Completions
  // row): nothing ticked = no override = no level sent; ticking two or more levels opts it in.
  const optInByOverride = opening.thinking?.optIn === "override";
  // The chips name each level on the model's full list, so a narrowing never relabels them.
  const chipRow = opening.thinking
    ? { thinking: { ...opening.thinking, levels: derivedThinking } }
    : undefined;
  const chosenThinking = derivedThinking.filter((level) =>
    form.thinkingLevels === null ? !optInByOverride : form.thinkingLevels.includes(level),
  );
  // An older server reports nothing, and a model with one level or none has nothing to narrow.
  const showThinking = savedConnection
    ? derivedThinking.length >= 2
    : isNew || opening.thinking !== undefined;

  /**
   * What a failed probe says. An entry its group cannot place fails upstream with MMSP's own
   * sentence — `No client for model "<id>": its family is not known`, or `Unknown client
   * type "<type>"` for a pin MMSP does not have, then the list of client types it does have —
   * which names an internal vocabulary and leaves the reader to infer what to do about it.
   * That case gets a message naming the problem and the fix its own shape calls for
   * (unroutableFix, which reads the config rather than matching that text); every
   * other failure still relays the upstream text, which is what makes a wrong key or a wrong
   * endpoint diagnosable. The relayed sentence is not lost either way: it goes to the console,
   * where a developer looking into a report can still read it.
   */
  const reportTestFailure = (message: string, error?: unknown) => {
    let text = S.models.testFailed(message);
    if (unroutableFix(form.provider, form.modelId, effectiveClientType) !== null) {
      console.warn(`[models] ${form.provider}/${form.modelId.trim()}: ${message}`);
      text = S.models.testNotRoutable;
    }
    // A request that failed goes by the rule; an answer that says the test failed carries the
    // provider's own words in its report.
    if (error !== undefined) toastApiError(error, { text, what: "a model test failed" });
    else {
      toastFailure(
        toldFailure(text, {
          what: "a model test failed",
          facts: [["Model", `${form.provider}/${form.modelId.trim()}`]],
          detail: message === "" ? null : message,
        }),
      );
    }
  };

  /**
   * Connectivity test: POST /models/test, sending the paired reference (provider, modelId)
   * in the request body (no URL-encoding concerns), along with the form's not-yet-saved
   * apiKey / baseUrl as overrides — so the user can verify right after typing a key without
   * saving first (an unsaved new model is entirely sourced from the request body: verify
   * before persisting).
   */
  const runTest = async () => {
    setTesting(true);
    try {
      // Always tests against the **current form draft**, unaffected by already-persisted
      // values (per user intent: test exactly what's typed right now):
      // - API key: use it if newly typed; if "clear" is checked, send clearApiKey (the
      //   server won't fall back to the stored key); only if neither applies does the server
      //   read the stored key (the frontend never sees the plaintext key, only its mask).
      // - base URL isn't sensitive, so the frontend always sends the form's current value (empty
      //   means null = none of the model's own, so the group's applies).
      const key = form.apiKeyInput.trim();
      const bu = form.baseUrl.trim();
      const body: ModelTestRequest = {
        provider: form.provider,
        modelId: form.modelId.trim(),
        baseUrl: bu ? bu : null,
      };
      if (key) body.apiKey = key;
      else if (form.clearApiKey) body.clearApiKey = true;
      if (form.clientType.trim()) body.clientType = form.clientType.trim();
      // Like base URL, the form's current value is always sent (not just when true): an
      // unsaved toggle-off must override a stored fast_mode=true, so the probe tests
      // exactly the draft's serving tier.
      body.fastMode = form.fastMode;
      const res = await api.testModel(projectId, body);
      if (res.ok) toastSuccess(S.models.testOk(res.latencyMs ?? 0));
      else reportTestFailure(res.message ?? "");
    } catch (e) {
      reportTestFailure(apiErrorText(e), e);
    } finally {
      setTesting(false);
    }
  };

  /**
   * Protocol detection: POST /models/detect probes the base URL and applies
   * the result to the form's clientType. Resolves to the detected client type, or null
   * when nothing matched / the probe failed, so the save path can decide from the same run
   * whether it may go on.
   *
   * No API key is required. The server resolves the probe credential in three layers — the
   * key typed here, else this entry's stored key, else the environment variable for
   * whichever protocol each probe speaks. The button can run without an entered key.
   * Google detection requires a successful listing, and may need a key.
   *
   * Outcomes are announced with a toast, like the connectivity test in this same dialog:
   * transient and non-blocking, nothing to dismiss before carrying on. The Toaster portals
   * to document.body on the `toast` layer, above the dialogs, so a toast raised from inside
   * this dialog renders above it rather than behind or clipped by it.
   *
   * Every failure — unreachable, timeout, gateway junk, nothing matched, an invalid URL
   * that never left the browser, a server error — raises the SAME message naming the two
   * things the user can act on (API key, base URL). Per maintainer: the finer distinctions
   * are invisible from the outside, and wording one of them as "the endpoint responded"
   * read as success. The per-probe outcomes stay in the endpoint's response for debugging.
   *
   * A stale run (superseded by a manual pick or a newer run) discards its result instead
   * of clobbering the form, and stays silent.
   */
  const detectOnce = async (mode: DetectMode): Promise<DetectOutcome | null> => {
    // What an empty result means depends on who asked. A manual run simply failed; a save
    // run silently resolves to the compatible client and says so, because the save it was
    // serving is still going through.
    const failed = (miss: DetectMiss) => {
      if (mode === "input") return;
      setDetectFailed(true);
      if (mode === "save") toastInfo(S.models.detectFellBack);
      else toastDetectFailed(miss);
    };
    // The model's own base URL, or — left blank — the one it follows, so a model in a group
    // whose settings name the endpoint can be probed without retyping it.
    const baseUrl = form.baseUrl.trim() || inherited.baseUrl?.trim() || "";
    // An unusable URL is just another failure: the server would 400 it, and the user gets
    // the same message either way rather than a distinct piece of API error text.
    if (!detectableBaseUrl(baseUrl)) {
      failed("check");
      return null;
    }
    const seq = ++detectSeq.current;
    setDetecting(true);
    setDetectFailed(false);
    try {
      const body: ModelProtocolDetectRequest = { baseUrl };
      const key = form.apiKeyInput.trim();
      if (key) body.apiKey = key;
      else if (form.clearApiKey) body.clearApiKey = true;
      const modelId = form.modelId.trim();
      if (modelId) {
        body.provider = form.provider;
        body.modelId = modelId;
      }
      const res = await api.detectProtocol(projectId, body);
      if (seq !== detectSeq.current) return null;
      if (res.detected) {
        // The protocol may have answered on a tidied-up form of the URL (a `/v1` added or
        // dropped, a pasted endpoint path removed). Saving the typed form would persist a
        // base URL the detected protocol is not served at, so the field takes the one that
        // answered and the outcome carries it on to the save path.
        const served = res.baseUrl;
        const patch = served !== undefined && served !== baseUrl ? { baseUrl: served } : {};
        if (mode !== "input") set({ clientType: res.detected, ...patch });
        return { clientType: res.detected, ...patch };
      }
      failed("none");
      return null;
    } catch (error) {
      if (seq === detectSeq.current) failed({ error });
      return null;
    } finally {
      if (seq === detectSeq.current) setDetecting(false);
    }
  };

  /**
   * Single-flight wrapper: a second trigger joins the run already in progress rather than
   * starting a rival probe (the button while the save path is probing, or vice versa).
   */
  const runDetect = (mode: DetectMode): Promise<DetectOutcome | null> => {
    if (detectInFlight.current) return detectInFlight.current;
    const run = detectOnce(mode).finally(() => {
      detectInFlight.current = null;
    });
    detectInFlight.current = run;
    return run;
  };

  /**
   * The Detect button. Announces BOTH outcomes: the user asked a question and gets an
   * answer either way. (The save path calls runDetect directly instead — a hit there needs
   * no announcement of its own, since the save it was serving carries straight on.)
   */
  const detectFromButton = async () => {
    const detected = await runDetect("manual");
    if (detected === null) return; // detectOnce already raised the failure toast
    const name = S.models.protocolNames[detected.clientType] ?? detected.clientType;
    toastSuccess(
      detected.baseUrl === undefined
        ? S.models.detectedProtocol(name)
        : S.models.detectedProtocolAndUrl(name, detected.baseUrl),
    );
  };

  // Only a deliberate click can start a billed completion. A failed request says nothing
  // about support, so only a definitive answer changes the switch.
  const detectInput = async (kind: InputKind) => {
    if (!isNew || !canEdit || saving || inputProbe.current) return;
    const modelId = form.modelId.trim();
    if (!modelId) {
      toastError(S.models.detectInputNeedsId);
      return;
    }
    const body: ModelVisionDetectRequest = {
      provider: form.provider,
      modelId,
      baseUrl: form.baseUrl.trim() || null,
    };
    const key = form.apiKeyInput.trim();
    if (key) body.apiKey = key;
    else if (form.clearApiKey) body.clearApiKey = true;
    if (probeClientType) body.clientType = probeClientType;

    inputProbe.current = body;
    setDetectingInput(kind);
    const vision = kind === "vision";
    const detect = vision ? api.detectVision : api.detectAudio;
    const text = vision ? S.models.detectVisionFailed : S.models.detectAudioFailed;
    const what = vision ? "vision detection failed" : "audio detection failed";
    try {
      // Match the route Add would select. A generic Chat Completions fallback cannot
      // represent audio, even if this server also offers a compatible Responses endpoint.
      if (needsProtocolDetectOnSave("save", form.provider, form.clientType, inherited)) {
        const route = await runDetect("input");
        if (inputProbe.current !== body) return;
        if (route) {
          body.clientType = route.clientType;
          if (route.baseUrl) body.baseUrl = route.baseUrl;
        }
      }
      const res = await detect(projectId, body);
      if (inputProbe.current !== body) return;
      if (res.outcome === "supported" || res.outcome === "unsupported") {
        // Commit the connection and answer together. User edits go through set() above.
        if (!form.clientType.trim() && body.clientType) {
          draft.patch({ clientType: body.clientType, baseUrl: body.baseUrl ?? "" });
        }
        const supported = res.outcome === "supported";
        setDetectedInputs((prev) => ({ ...prev, [kind]: supported }));
        if (supported) toastSuccess(vision ? S.models.detectVisionOk : S.models.detectAudioOk);
        else toastInfo(vision ? S.models.detectVisionNo : S.models.detectAudioNo);
      } else {
        toastFailure(
          toldFailure(text, {
            what,
            facts: [["Model", `${form.provider}/${modelId}`]],
            detail: res.message ?? null,
          }),
        );
      }
    } catch (error) {
      if (inputProbe.current === body) toastApiError(error, { text, what });
    } finally {
      if (inputProbe.current === body) {
        inputProbe.current = null;
        setDetectingInput(null);
      }
    }
  };

  /**
   * Manual protocol override from the in-field picker — a protocol of the model's own, or null
   * to drop it and follow the group again. Bumping the run counter supersedes any in-flight
   * detection, so a late result cannot clobber a choice the user just made.
   */
  const pickProtocol = (clientType: ProtocolClientType | null) => {
    detectSeq.current++;
    setDetecting(false);
    setDetectFailed(false);
    set({ clientType: clientType ?? "" });
  };

  /**
   * Validate and convert pricing back to USD storage; returns null on validation failure —
   * every error is placed below the offending input, which is highlighted red (no more
   * top-level banner: it's too far from the error site, and with three price fields it's
   * hard to tell which one is wrong).
   */
  // base URL required-field policy: an endpoint behind a compatible OpenAI-protocol client
  // can't be inferred — needed for custom / user-defined groups and entries using one of those
  // clients; not for entries routed within a first-party vendor group, nor for an
  // `openai-official` pin (an official client has its vendor's default endpoint). The Penguin
  // Go relay needs one too: its shared key must never fall through to a vendor default. The
  // FIELD is required only where nothing else supplies the endpoint — the group's settings fill
  // a blank one, so there it may stay blank. Shared by validation and the input's `required`.
  const openAiLike =
    OPENAI_COMPATIBLE_CLIENT_TYPES.has(effectiveClientType.toLowerCase()) ||
    form.provider === "custom" ||
    providerInfo(form.provider) === undefined;
  const baseUrlRequired =
    (form.provider === PENGUIN_GO_PROVIDER_ID || (!preset && openAiLike)) &&
    !inherited.baseUrl?.trim();
  // Custom-like groups (custom + user-defined) pick among the protocol clients the picker
  // offers (PROTOCOL_CLIENT_TYPES): the base URL field's suffix becomes the protocol picker
  // there, unless the entry is pinned to a client outside them — that keeps the read-only note
  // below instead. Gateways stay pinned to their preset protocol (their base URL is fixed too).
  const customLikeGroup = form.provider === "custom" || providerInfo(form.provider) === undefined;
  const showProtocolSelector =
    customLikeGroup && isGenericProtocolClientType(form.clientType) && !preset;
  // A viewer without edit rights gets the plain grey suffix: the picker would offer writes
  // the save path rejects anyway.
  const showProtocolPicker = showProtocolSelector && canEdit;
  // Protocol-path suffix shown inside the base URL field (every model, even while the
  // field is empty): the path the client appends to the base URL, i.e. the endpoint
  // shape a custom URL must serve. Recomputed from the live form so switching the
  // group in add mode, or typing an id of another vendor family, updates it.
  const protocolPath = protocolPathForModel(form.provider, effectiveClientType, form.modelId);
  // Which protocol the picker shows as the model's own — null while it has none.
  const protocolChoice = protocolSelectorValue(form.clientType);
  // A protocol the group decides (its settings name one): the picker's first row follows it,
  // and with no protocol of its own the model shows the group's path.
  const followGroup =
    inherited.clientType !== undefined
      ? {
          label: S.models.protocolFollowGroup,
          description: S.models.protocolNames[inherited.clientType] ?? inherited.clientType,
          onPick: () => pickProtocol(null),
        }
      : undefined;
  // In the picker, a protocol neither chosen nor inherited has no path to show: the field
  // would otherwise display /chat/completions and read as a decision the user never made. The
  // placeholder takes its place until a pick or a detection lands. (The read-only suffix used
  // by preset groups keeps showing the real path — those entries genuinely route that way.)
  const suffixLabel =
    showProtocolPicker && protocolChoice === null && followGroup === undefined
      ? S.models.protocolUnset
      : protocolPath;

  const modelLabel = modelLabelOf(form.displayName, form.modelId);

  /**
   * What is wrong with the draft, per field. Shown once Add or Save was pressed (the kit's Forms
   * pattern), then live; each error sits below its input, which turns red.
   */
  const fieldErrors = ((): FieldErrors => {
    const modelId = form.modelId.trim();
    const ref: ModelRefDto = { provider: form.provider, modelId };
    const errs: FieldErrors = {};
    if (!modelId) errs.modelId = S.models.modelIdRequired;
    // A new or renamed (provider, modelId) must not duplicate another entry (renaming back to itself isn't a conflict).
    else if (!sameModelRef(ref, form.original) && existingRefs.some((r) => sameModelRef(r, ref))) {
      errs.modelId = S.models.modelIdExists;
    }
    if (baseUrlRequired && !form.baseUrl.trim()) errs.baseUrl = S.models.baseUrlRequired;

    // Under PUT full-table replace semantics, omitting pricing means deleting it: all three
    // prices must be either all empty or all filled, to avoid a partial entry silently
    // clearing already-configured pricing (context window likewise must be a valid number, to prevent silent loss).
    const priceFields = [
      ["cacheRead", form.cacheRead.trim()],
      ["cacheWrite", form.cacheWrite.trim()],
      ["output", form.output.trim()],
    ] as const;
    const filled = priceFields.filter(([, v]) => v !== "").length;
    // A modality price prices nothing without the text prices it sits beside: they are the row's
    // pricing, and a row saved without them saves no pricing at all.
    const needsText = filled > 0 || hasModalityInput(form.modalityInputs);
    for (const [key, v] of priceFields) {
      // Partial fill: highlight the missing fields red (the filled-in ones are fine).
      if (v === "" && needsText) errs[key] = S.models.pricingAllOrNone;
      else if (v !== "" && !Number.isFinite(Number(v))) errs[key] = S.models.pricingInvalid;
    }
    const contextWindow = form.contextWindow.trim();
    if (contextWindow && !Number.isFinite(Number(contextWindow))) {
      errs.contextWindow = S.models.contextWindowInvalid;
    }
    // Output cap: digits-only input can still hold "0"/pasted junk; the server requires a positive integer.
    const maxTokensInput = form.maxTokens.trim();
    if (
      maxTokensInput &&
      !(Number.isInteger(Number(maxTokensInput)) && Number(maxTokensInput) > 0)
    ) {
      errs.maxTokens = S.models.maxTokensInvalid;
    }
    return errs;
  })();
  const modalityErrors = modalityInputErrors(form.modalityInputs);
  const valid = Object.keys(fieldErrors).length === 0 && Object.keys(modalityErrors).length === 0;
  /**
   * Whether the dialog holds a change to save: an edit, or the move to the custom group it was
   * opened to make (that move is where it opened, so closing asks nothing about it).
   */
  const changed = draft.dirty || movedToCustom;
  /** The bindings it can serve and is not chosen for yet: what a tool model's "Use model" takes. */
  const pendingUse = usage.filter((target) => !target.current);
  /** The ones it is chosen for: what "Stop using model" takes it off, and its In use tag. */
  const heldUse = usage.filter((target) => target.current);
  const inUseMark = inUseTag(heldUse.map((target) => target.title));
  // Checked on Add or Save; after the first press, as the fields change.
  const [submitted, setSubmitted] = useState(false);
  const shownErrors: FieldErrors = submitted ? fieldErrors : {};
  /**
   * Marks the draft checked; when something is wrong, its fields say so on this render (the
   * fold opens on its own for one inside it) and the caret goes to the first. True when valid.
   */
  const check = (): boolean => {
    setSubmitted(true);
    if (valid) return true;
    focusFirstInvalid();
    return false;
  };
  // A wrong field inside the closed fold opens it, so no error is said out of view.
  // Keyed on which fields are wrong: a reader who folds it again is left alone until another one is.
  const foldedWrong = foldedErrors(shownErrors, isNew).join(" ");
  useEffect(() => {
    if (foldedWrong !== "") setDetailsOpen(true);
  }, [foldedWrong]);

  /** The row a save sends, from a valid draft: prices back in USD, defaults filled in. */
  const built = ((): { row: RowState; cancelsPromotion: boolean } | null => {
    if (!valid) return null;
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
    // The server cancels the promotion (and the platform's schedule) of a row saved with a new
    // price or identity, so the row drops them too: the card would otherwise keep showing them
    // until the save lands.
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
        // Custom models with an empty context window fall back to the default value (preset models left empty just mean "unknown", not auto-filled).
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
  })();
  /** Saving now would cancel the row's running promotion, which is asked about first. */
  const dropsPromotion = built !== null && built.cancelsPromotion && promotion !== undefined;

  /**
   * Commit one dialog action and wait for its answer: the host closes the dialog once the write
   * lands, and on a failure the dialog stays as it was, draft and all. Saving a custom-like
   * entry whose protocol is still unset detects it FIRST and continues with whatever comes back:
   * asking the endpoint is more reliable than guessing, so it is worth the round-trip.
   *
   * A probe that finds nothing no longer blocks (per maintainer: 默认都走兼容类型). The save
   * goes through on the compatible client, with a toast saying that is what happened —
   * detection is an accuracy improvement, not a gate, and refusing to save left the user
   * stuck on an endpoint that simply cannot be probed. Nothing unstartable is written
   * either way, because the fallback is a real client.
   *
   * The other actions (set-default / set-vision-proxy / remove) do not probe: they are not
   * the user saying "this model is ready", and rowToEntry's fallback still applies. Remove
   * names the row as loaded and writes nothing of the draft; set-default and set-vision-proxy
   * carry the draft with them, so they wait for it to be valid like Save does.
   */
  const submit = async (action: DialogAction) => {
    let next: RowState;
    if (action === "remove") next = form;
    else if (built !== null) next = built.row;
    else return;
    setSaving(true);
    let closed = false;
    try {
      if (needsProtocolDetectOnSave(action, next.provider, next.clientType, inherited)) {
        // Joins a run already started from the Detect button rather than probing twice.
        const detected = await runDetect("save");
        next = {
          ...next,
          clientType: detected?.clientType ?? DEFAULT_CUSTOM_CLIENT_TYPE,
          // The draft was snapshotted before the probe, so a base URL the probe corrected
          // has to be carried over by hand — otherwise the entry saves a URL the detected
          // protocol is not served at.
          ...(detected?.baseUrl !== undefined ? { baseUrl: detected.baseUrl } : {}),
        };
      }
      closed = await onSubmit(next, action);
    } finally {
      if (!closed) setSaving(false);
    }
  };
  /** Every way out — Cancel, Esc, the ×, a press outside — asks first while the draft holds edits. */
  const requestClose = useGuardedClose(onClose, draft.scope, { locked: saving });

  // Provider info for the current group (updates live as the group dropdown
  // changes): the "get model id / API key" links come from it (shown next to
  // the model id and API key labels in both the add and edit dialogs; custom
  // and self-defined groups have no link).
  const dialogProvider = providerInfo(form.provider);
  // The variables a blank key may be PRESENTED as covered by, for the entry as drafted (the
  // catalog's modelEnvironment, which the server's masked preview reads too): what MMSP's routed
  // client reads, which is nothing for a base URL other than its own default endpoint (a
  // gateway's endpoint, a custom or vLLM server, a vendor's second host, a proxy). A custom,
  // vLLM or user-group row with no base URL anywhere does get its protocol client's variable,
  // as its Session would, and the note below says where its requests go. The hint and the
  // stored-mask block below follow this.
  const liveEnv = envHintFor(
    form.provider,
    form.modelId,
    form.clientType,
    form.baseUrl,
    groupShape(group),
  );
  const liveEnvKey = liveEnv.apiKeyEnv;
  // An id this entry's group cannot place (see unroutableFix). The save is refused by the
  // server for a new or rekeyed entry, so the warning and its way out are shown before the
  // attempt; a row that was already stored keeps saving and carries the same warning on its
  // card.
  const routingFix = unroutableFix(form.provider, form.modelId, effectiveClientType);

  const ids = useId();
  const idFor = (field: string) => `${ids}-${field}`;

  /** The group list: the groups a model may sit in, then the user-defined ones. */
  const groupItems = [
    // Built-in groups: the ones that take hand-added models (custom, vLLM, OpenRouter,
    // TokenDance, SiliconFlow, Atlas Cloud, Runcrate), and the group the row was loaded in — a
    // row already in another gateway or a vendor group may stay there, but no other row may be
    // moved into one (the server refuses that as an addition, model_not_addable). The current
    // value stays listed so it is valid.
    ...MODEL_PROVIDERS.filter(
      (p) => isAddableGroup(p.id) || p.id === row?.original?.provider || p.id === form.provider,
    ).map((p) => ({ value: p.id, label: p.label })),
    // User-defined groups, the current value among them: the non-catalog providers of the
    // existing entries (plus the current one), by name, after the built-in groups — so an entry
    // can be regrouped into an existing user-defined group.
    ...[...new Set(existingRefs.map((r) => r.provider).concat(form.provider))]
      .filter((p) => !MODEL_PROVIDERS.some((k) => k.id === p))
      .sort()
      .map((p) => ({ value: p, label: p })),
  ];

  /** Identity: the upstream model id (renamable; "get model ids" beside its label), the display
   * name and the group — the group is the entry's provider field, and changing it or the id is
   * a key change, submitted together as renamedFrom. */
  const identityFields = (
    <>
      <Field data-invalid={shownErrors.modelId !== undefined || undefined}>
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor={idFor("id")}>{S.models.modelId}</FieldLabel>
          {dialogProvider?.modelsUrl && (
            <Link href={dialogProvider.modelsUrl} external variant="standalone">
              {S.models.getModelIds}
            </Link>
          )}
        </div>
        <Input
          id={idFor("id")}
          required
          value={form.modelId}
          disabled={!canEdit}
          aria-invalid={shownErrors.modelId !== undefined || undefined}
          onChange={(e) => set({ modelId: e.target.value })}
          className="font-mono"
          autoComplete="off"
          autoFocus={isNew}
          aria-describedby={idFor("id-under")}
        />
        {/* What goes in the field stays on screen while typing (the kit's Forms pattern); an
            error takes its place. */}
        {shownErrors.modelId ? (
          <FieldError id={idFor("id-under")}>{shownErrors.modelId}</FieldError>
        ) : (
          <FieldDescription id={idFor("id-under")}>{S.models.modelIdHint}</FieldDescription>
        )}
      </Field>
      {routingFix !== null && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertDescription>{S.models.autoRouteNone}</AlertDescription>
          {canEdit && (
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  set({
                    provider: "custom",
                    clientType: clientTypeAfterProviderChange(
                      "custom",
                      form.clientType,
                      inheritedConnection("custom", form.modelId, providers.custom),
                    ),
                  })
                }
              >
                {S.models.useCustomGroup}
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={idFor("name")}>{S.models.displayName}</FieldLabel>
          <Input
            id={idFor("name")}
            value={form.displayName ?? ""}
            disabled={!canEdit}
            onChange={(e) => set({ displayName: e.target.value })}
            autoComplete="off"
            placeholder={S.models.displayNameHint}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={idFor("group")}>{S.models.providerGroup}</FieldLabel>
          <Select
            items={groupItems}
            value={form.provider}
            disabled={!canEdit}
            onValueChange={(provider) => {
              if (provider === null) return;
              set({
                provider,
                clientType: clientTypeAfterProviderChange(
                  provider,
                  form.clientType,
                  inheritedConnection(provider, form.modelId, providers[provider]),
                ),
              });
            }}
          >
            <SelectTrigger id={idFor("group")} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    </>
  );

  // The variable a blank API key would actually be covered by: no key of the model's own nor
  // of its group's, the entry routes to a variable (resolved live, so it follows the id /
  // protocol as they are edited), and that variable is one the server reported a value for.
  // Knowing a variable's *name* is not knowing it is set — promising an unset one would tell
  // the user to leave the field empty and leave the model with no key at all.
  const envHintKey =
    !form.credential?.apiKeyMasked &&
    inherited.apiKeySource !== "provider" &&
    liveEnvKey !== undefined &&
    detectedEnvKeys.has(liveEnvKey)
      ? liveEnvKey
      : undefined;
  const { apiKey: apiKeyHint, baseUrl: baseUrlHint } = connectionPlaceholders(form, group, {
    envKey: envHintKey,
    // A blank key sent as none (an open MMSP or vLLM server); the variable, where set, wins.
    keyless: keylessFor(
      form.provider,
      form.modelId,
      form.clientType,
      form.baseUrl,
      groupShape(group),
    ),
    baseUrlRequired,
  });
  // Where a blank key's requests go, shown only beside the env fallback hint (hence keyed off
  // the same envHintKey). A vendor group whose client defaults to one of two hosts (zhipu /
  // moonshot) says how to reach the other one, when this entry goes through the provider's
  // own client (the resolved envKey matches the provider). Any other group's row on a protocol
  // client with no base URL anywhere — custom, vLLM, a user group — names the endpoint its
  // requests go to, the client's default as MMSP records it (https://api.openai.com/v1 for the
  // OpenAI protocols), unless the matching `*_BASE_URL` is set, so a self-hosted id is never
  // sent there unannounced.
  const envNote =
    envHintKey === undefined
      ? undefined
      : envHintKey === dialogProvider?.envKey && S.models.providerEnvNotes[form.provider]
        ? S.models.providerEnvNotes[form.provider]
        : !isVendorGroup(form.provider) &&
            liveEnv.baseUrlEnv !== undefined &&
            liveEnv.defaultBaseUrl !== undefined
          ? S.models.envBaseUrlNote(liveEnv.defaultBaseUrl, liveEnv.baseUrlEnv)
          : undefined;
  // The add dialog's note on the protocol a new model will speak, inside its Details: the
  // group's (with blank fields following the group where it also names the endpoint, the user's
  // own endpoint where it does not), or — a custom / user-defined group with nothing to follow —
  // how to pick or detect one. A group that sets no protocol routes the model by its id, which
  // needs no note.
  const inheritedProtocolName =
    inherited.clientType !== undefined
      ? (S.models.protocolNames[inherited.clientType] ?? inherited.clientType)
      : undefined;
  const addNote =
    inheritedProtocolName !== undefined
      ? inherited.baseUrl !== undefined
        ? S.models.addProtocolHintInherit(inheritedProtocolName)
        : S.models.addProtocolHintPinned(inheritedProtocolName)
      : customLikeGroup
        ? S.models.addProtocolHintDetect
        : undefined;

  const inputControl = (kind: InputKind) => {
    const vision = kind === "vision";
    const label = vision ? S.models.vision : S.models.audioInput;
    const pending = detectingInput === kind;
    const id = idFor(vision ? "vision" : "audio");
    return (
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          {/* Off, images are read through the vision proxy model. */}
          {vision && !form.vision && (
            <FieldDescription>{S.models.visionOffProxyHint}</FieldDescription>
          )}
        </FieldContent>
        {/* A press sends a real (tiny) request, which the provider may charge for, so it never
            runs on its own; a double press counts once. */}
        {canEdit && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  // Taller than the label's line, which it stands on with the switch.
                  className="-my-1"
                  aria-label={vision ? S.models.detectVision : S.models.detectAudio}
                  disabled={saving || detecting || detectingInput !== null}
                  focusableWhenDisabled
                  onClick={(event) => {
                    if (event.detail < 2) void detectInput(kind);
                  }}
                />
              }
            >
              {pending && <Spinner />}
              {pending ? S.models.detecting : S.models.detectInput}
            </TooltipTrigger>
            <TooltipContent>{S.models.detectInputHint}</TooltipContent>
          </Tooltip>
        )}
        <Switch
          id={id}
          checked={form[kind] === true}
          disabled={!canEdit || saving || pending}
          onCheckedChange={(enabled) => {
            const remaining = { ...detectedInputs };
            delete remaining[kind];
            setDetectedInputs(remaining);
            set({ [kind]: enabled });
          }}
          aria-label={label}
        />
      </Field>
    );
  };

  /** The add dialog folds all blocks. Saved models keep the actions and connection in view. */
  const slots: Record<ModelDialogSlot, ReactNode> = {
    // Model-level actions: test connectivity (for a new model, fill in the id and key to verify
    // before saving), and set as the default model, or use and stop using a tool model. Each job
    // one by one, a chat model's included, is the Default model settings dialog's. Delete sits
    // apart, at the start of the footer.
    actions: canEdit && (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={testing || !form.modelId.trim()}
          onClick={() => void runTest()}
        >
          {testing && <Spinner />}
          {testing ? S.models.testing : S.models.testConnection}
        </Button>
        {/* One button beside the test. A chat model becomes the default chat model: that writes
            the draft with it, so it waits for the draft to be valid, like Save. A tool model
            cannot hold a chat: "Use model" chooses it for every binding it can serve while one
            is still another model's (asked first), and once it holds them all "Stop using model"
            takes it off them (at once: it only takes this model off its own assignments). A
            binding names the saved model, so those wait while the draft holds unsaved edits. */}
        {!isNew &&
          (form.chatEligible !== false ? (
            !isDefault && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => {
                  // It writes the draft with it, so the draft is checked first, as on Save.
                  if (check()) setConfirming("setDefault");
                }}
              >
                {S.models.setDefault}
              </Button>
            )
          ) : pendingUse.length > 0 ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving || changed || usageBusy}
                    focusableWhenDisabled
                    onClick={() => setConfirming("use")}
                  />
                }
              >
                {S.models.useModel}
              </TooltipTrigger>
              <TooltipContent>{S.models.useHint(pendingUse.map((t) => t.title))}</TooltipContent>
            </Tooltip>
          ) : (
            heldUse.length > 0 && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving || changed || usageBusy}
                      focusableWhenDisabled
                      onClick={() => void submit("stopUsing")}
                    />
                  }
                >
                  {S.models.stopUsing}
                </TooltipTrigger>
                <TooltipContent>
                  {S.models.stopUsingHint(heldUse.map((t) => t.title))}
                </TooltipContent>
              </Tooltip>
            )
          ))}
      </div>
    ),
    // The API key, with the vendor's key console beside its label.
    apiKey: (
      <Field>
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor={idFor("key")}>{S.models.apiKey}</FieldLabel>
          {dialogProvider?.apiKeyUrl && (
            <Link href={dialogProvider.apiKeyUrl} external variant="standalone">
              {S.models.getApiKey}
            </Link>
          )}
        </div>
        <PasswordInput
          id={idFor("key")}
          value={form.apiKeyInput}
          disabled={!canEdit}
          onChange={(e) => set({ apiKeyInput: e.target.value, clearApiKey: false })}
          className="font-mono"
          autoComplete="off"
          autoFocus={!isNew && !atPrice}
          placeholder={apiKeyHint}
        />
        {envNote && <FieldDescription>{envNote}</FieldDescription>}
        {/* The stored key as the server masks it, when it was set, and the box that clears it. */}
        {form.credential?.apiKeyMasked && !form.apiKeyInput && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
            <span className="font-mono">{form.credential.apiKeyMasked}</span>
            {form.credential.createdAt && (
              <span>
                {S.common.created} {formatDateTime(form.credential.createdAt)}
              </span>
            )}
            {canEdit && (
              <Field orientation="horizontal" className="w-auto">
                <Checkbox
                  id={idFor("clear")}
                  checked={form.clearApiKey}
                  onCheckedChange={(on) => set({ clearApiKey: on })}
                />
                <FieldLabel htmlFor={idFor("clear")} className="font-normal">
                  {S.models.clearApiKey}
                </FieldLabel>
              </Field>
            )}
          </div>
        )}
        {/* A detected first-party env fallback, shown like a stored key: where it comes from in
            place of when it was set, and no clear control — an environment variable cannot be
            cleared from here. Typing a new key hides it like the stored one; once saved, the
            stored key takes priority. The mask is the SAVED row's: once the draft resolves to
            another variable or to none (a proxy base URL typed over a vendor row), it is hidden
            rather than left promising a key the draft will not have. */}
        {!form.credential?.apiKeyMasked &&
          form.envKeyMasked !== undefined &&
          liveEnvKey === form.envKey &&
          !form.apiKeyInput && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground">
              <span className="font-mono">{form.envKeyMasked}</span>
              <span>{S.models.readFromEnv}</span>
            </div>
          )}
      </Field>
    ),
    // The base URL (required for custom / user-defined groups and the OpenAI-compatible
    // protocols — see baseUrlRequired). The end of the field shows the protocol path the client
    // appends to it, for every model and while the field is empty; for custom / user-defined
    // groups that path IS the protocol picker (protocol-suffix.tsx), and Detect sits beside the
    // label. No verdict is written under the field: both outcomes are toasts, and the path
    // shows where the protocol ended up.
    baseUrl: (
      <Field data-invalid={shownErrors.baseUrl !== undefined || undefined}>
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor={idFor("url")} info={S.models.baseUrlSuffixTitle}>
            {S.models.baseUrl}
          </FieldLabel>
          {/* Always live: no API key is needed (the server falls back to the stored key and
              then probes anonymously), and what goes wrong is said in a toast. */}
          {showProtocolPicker && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    disabled={detecting}
                    focusableWhenDisabled
                    onClick={() => void detectFromButton()}
                  />
                }
              >
                {detecting && <Spinner />}
                {detecting ? S.models.detecting : S.models.detectProtocol}
              </TooltipTrigger>
              <TooltipContent>{S.models.detectProtocolHint}</TooltipContent>
            </Tooltip>
          )}
        </div>
        <InputGroup>
          <InputGroupInput
            id={idFor("url")}
            required={baseUrlRequired}
            value={form.baseUrl}
            disabled={!canEdit}
            aria-invalid={shownErrors.baseUrl !== undefined || undefined}
            // Editing the URL retires the previous run's verdict: it described the old
            // endpoint, and leaving it up would keep asserting a result for a URL that is no
            // longer in the field.
            onChange={(e) => {
              setDetectFailed(false);
              set({ baseUrl: e.target.value });
            }}
            className="font-mono"
            placeholder={baseUrlHint}
          />
          <InputGroupAddon align="inline-end">
            {showProtocolPicker ? (
              <ProtocolSuffixMenu
                value={protocolChoice}
                path={suffixLabel}
                detecting={detecting}
                tone={detectFailed ? "warn" : null}
                follow={followGroup}
                onPick={pickProtocol}
              />
            ) : (
              <InputGroupText className="font-mono">{protocolPath}</InputGroupText>
            )}
          </InputGroupAddon>
        </InputGroup>
        <FieldError>{shownErrors.baseUrl}</FieldError>
      </Field>
    ),
    // The context window and the max output tokens side by side, the "Token" unit at the end of
    // each box, the rule under each. Max output tokens is a per-model cap on the request's
    // output — set, it wins over the Agent's system_config value; empty inherits it (it lets a
    // small-context local model stay under its window).
    limits: (
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field data-invalid={shownErrors.contextWindow !== undefined || undefined}>
          <FieldLabel htmlFor={idFor("context")}>{S.models.contextWindow}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={idFor("context")}
              value={form.contextWindow}
              inputMode="numeric"
              disabled={!canEdit}
              aria-invalid={shownErrors.contextWindow !== undefined || undefined}
              onChange={(e) => set({ contextWindow: digitsOnly(e.target.value) })}
              className="font-mono"
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{S.models.tokenUnit}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {shownErrors.contextWindow ? (
            <FieldError>{shownErrors.contextWindow}</FieldError>
          ) : (
            <FieldDescription>
              {preset
                ? S.models.contextWindowHint
                : S.models.contextWindowDefaultHint(CUSTOM_CONTEXT_DEFAULT)}
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={shownErrors.maxTokens !== undefined || undefined}>
          <FieldLabel htmlFor={idFor("max")}>{S.models.maxTokens}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={idFor("max")}
              value={form.maxTokens}
              inputMode="numeric"
              disabled={!canEdit}
              aria-invalid={shownErrors.maxTokens !== undefined || undefined}
              onChange={(e) => set({ maxTokens: digitsOnly(e.target.value) })}
              className="font-mono"
            />
            <InputGroupAddon align="inline-end">
              <InputGroupText>{S.models.tokenUnit}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {shownErrors.maxTokens ? (
            <FieldError>{shownErrors.maxTokens}</FieldError>
          ) : (
            <FieldDescription>{S.models.maxTokensTitle}</FieldDescription>
          )}
        </Field>
      </div>
    ),
    // Pricing: three fields with labels of their own (… price), the currency at the start of
    // each box and the unit (/M tok) at its end; each error under its field, and under the three
    // the rule they share (blank is not costed), which each field names as its description. The
    // fields hold the list price, not the promotional price the card prints: the promotion is
    // stored apart and taken off when usage is priced, which that line also says, since typing a
    // different price cancels it.
    pricing: (
      <div className="flex flex-col gap-2">
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {(
            [
              ["cacheRead", S.models.priceCacheRead, form.cacheRead],
              ["cacheWrite", S.models.priceCacheWrite, form.cacheWrite],
              ["output", S.models.priceOutput, form.output],
            ] as Array<[keyof FieldErrors & keyof RowState, string, string]>
          ).map(([key, label, value]) => (
            <Field key={key} data-invalid={shownErrors[key] !== undefined || undefined}>
              <FieldLabel htmlFor={idFor(key)}>{label}</FieldLabel>
              <InputGroup>
                <InputGroupAddon>
                  <InputGroupText>{CURRENCY_SYMBOL[currency]}</InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  id={idFor(key)}
                  value={value}
                  inputMode="decimal"
                  disabled={!canEdit}
                  aria-invalid={shownErrors[key] !== undefined || undefined}
                  aria-describedby={idFor("price-rule")}
                  autoFocus={atPrice && key === "cacheRead"}
                  onChange={(e) => set({ [key]: decimalOnly(e.target.value) })}
                  className="text-right font-mono"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>{S.models.priceUnitShort}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              <FieldError>{shownErrors[key]}</FieldError>
            </Field>
          ))}
        </div>
        <FieldDescription id={idFor("price-rule")}>{S.models.priceBlankHint}</FieldDescription>
        {promotion !== undefined && (
          <FieldDescription>
            {S.models.promotionPriceHint(Math.round(promotion * 100))}
          </FieldDescription>
        )}
        {form.modalityInputs !== undefined && (
          <ModalityPricesEditor
            // A wrong field keeps the table open: Save never waits on something out of view.
            open={modalityOpen || (changed && Object.keys(modalityErrors).length > 0)}
            onToggle={() => setModalityOpen((v) => !v)}
            inputs={form.modalityInputs}
            errors={changed ? modalityErrors : {}}
            canEdit={canEdit}
            currencySymbol={CURRENCY_SYMBOL[currency]}
            onChange={(key, value) =>
              set({ modalityInputs: { ...form.modalityInputs!, [key]: decimalOnly(value) } })
            }
          />
        )}
      </div>
    ),
    // Capability switches, one row each: what a new model takes in (a saved one shows it as
    // badges), and fast mode where the connection has it.
    capabilities: (isNew || showFastMode) && (
      <>
        {isNew && inputControl("vision")}
        {isNew && inputControl("audioInput")}
        {/* Fast mode: per-model opt-in to the provider's faster serving tier (premium pricing),
            offered only where MMSP's routed client puts the parameter on the wire
            (fastModeProtocol). Switching it on is confirmed (premium billing); off is at once —
            it is the documented escape from a model that rejects the parameter. */}
        {showFastMode && (
          <Field orientation="horizontal">
            <FieldContent>
              {/* What it buys and costs sits behind the "?" beside the label, not under the
                  switch: a toggle's meaning is read once. */}
              <FieldLabel htmlFor={idFor("fast")} info={S.models.fastModeInfo}>
                {S.models.fastMode}
              </FieldLabel>
              {/* Reachable only for a stored annotation the rule would not have offered (a
                  hand-edited config, `--fast-mode`, or an id renamed after the fact): the switch
                  stays so it can be turned off, and says why it should be. */}
              {form.fastMode && fastProtocol === undefined && (
                <FieldDescription className="flex items-start gap-1.5">
                  <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  {S.models.fastModeUnsupported}
                </FieldDescription>
              )}
            </FieldContent>
            <Switch
              id={idFor("fast")}
              checked={form.fastMode}
              disabled={!canEdit}
              onCheckedChange={(fastMode) => {
                if (fastMode) setConfirmingFastMode(true);
                else set({ fastMode: false });
              }}
              aria-label={S.models.fastMode}
            />
          </Field>
        )}
      </>
    ),
    // The levels the thinking pickers list: the derived ones, narrowed here. Every level on is no
    // override (nothing stored); the last two cannot be turned off, since one is no choice.
    thinking: showThinking && (
      <Field>
        <FieldLabel
          info={optInByOverride ? S.models.thinkingLevelsOptInInfo : S.models.thinkingLevelsInfo}
        >
          {S.models.thinkingLevels}
        </FieldLabel>
        {savedConnection ? (
          <>
            <ToggleGroup
              multiple
              variant="outline"
              size="sm"
              className="flex-wrap"
              aria-label={S.models.thinkingLevels}
              disabled={!canEdit}
              value={chosenThinking}
              onValueChange={(values: string[]) => {
                const kept = derivedThinking.filter((level) => values.includes(level));
                if (optInByOverride) {
                  // One ticked level is a draft on the way to two; it saves as no override.
                  set({ thinkingLevels: kept.length === 0 ? null : kept });
                  return;
                }
                if (values.length < 2) return;
                set({ thinkingLevels: kept.length === derivedThinking.length ? null : kept });
              }}
            >
              {derivedThinking.map((level) => (
                <ToggleGroupItem
                  key={level}
                  value={level}
                  disabled={
                    !optInByOverride && chosenThinking.length <= 2 && chosenThinking.includes(level)
                  }
                >
                  {thinkingLevelName(chipRow, level)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <FieldDescription>
              {optInByOverride ? S.models.thinkingLevelsOptIn : S.models.thinkingLevelsMin}
            </FieldDescription>
          </>
        ) : (
          <FieldDescription>{S.models.thinkingLevelsSaveFirst}</FieldDescription>
        )}
      </Field>
    ),
  };
  const folded = foldedSlots(isNew);
  /** The blocks in view (`false`) or in the fold (`true`), in the dialog's order; absent ones skipped. */
  const slotNodes = (inFold: boolean) =>
    MODEL_DIALOG_SLOTS.filter((slot) => folded.has(slot) === inFold && slots[slot]).map((slot) => (
      <Fragment key={slot}>{slots[slot]}</Fragment>
    ));
  const homepage = row ? modelHomepageUrl(row.provider, row.modelId) : undefined;
  const busy = saving || detecting;

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      {/* The group settings' width: the longest catalog endpoint and its protocol path read
          whole in the base URL field. */}
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isNew ? S.models.addTitle : S.models.editTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!canEdit || busy) return;
            // An unchanged model has nothing to write; a new one is checked however empty.
            if (!isNew && !changed) return;
            if (!check()) return;
            if (dropsPromotion) setConfirming("save");
            else void submit("save");
          }}
        >
          <DialogBody>
            <FieldGroup>
              {/* A saved model's identity as an Item: its maker's mark, its name, its upstream id
                (when a display name stands above it) and its marks — the same ones its card
                wears — with the model's page as the row's action. */}
              {!isNew && (
                <Item variant="muted" size="sm">
                  <ItemMedia>
                    <ModelMark provider={form.provider} modelId={form.modelId} name={modelLabel} />
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle>{modelLabel}</ItemTitle>
                    {/* Tested on the trimmed value: clearing the name leaves an empty string,
                      which is just as nameless. */}
                    {form.displayName?.trim() && (
                      <ItemDescription className="truncate font-mono">
                        {form.modelId}
                      </ItemDescription>
                    )}
                    {(isDefault ||
                      inUseMark ||
                      (form.vision && form.chatEligible !== false) ||
                      showAudio ||
                      isVisionModel) && (
                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        {isDefault && <Badge>{S.models.default}</Badge>}
                        {inUseMark && (
                          <Tooltip>
                            <TooltipTrigger render={<Badge variant="secondary" tabIndex={0} />}>
                              {inUseMark.label}
                            </TooltipTrigger>
                            <TooltipContent>{inUseMark.title}</TooltipContent>
                          </Tooltip>
                        )}
                        {form.vision && form.chatEligible !== false && (
                          <Badge variant="outline">{S.models.visionBadge}</Badge>
                        )}
                        {showAudio && <Badge variant="outline">{S.models.audioBadge}</Badge>}
                        {isVisionModel && (
                          <Badge variant="outline">{S.models.visionModelBadge}</Badge>
                        )}
                      </div>
                    )}
                  </ItemContent>
                  {homepage && (
                    <ItemActions>
                      <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={<a href={homepage} target="_blank" rel="noopener noreferrer" />}
                      >
                        {S.models.homepage}
                        <ExternalLinkIcon />
                      </Button>
                    </ItemActions>
                  )}
                </Item>
              )}

              {/* Adding a model: the identity fields alone are in view (the "get model ids" link
                beside the id); everything else is in Details, since a new model follows its
                group. */}
              {isNew && identityFields}

              {/* In view on a saved model: its actions, the API key and the base URL. */}
              {slotNodes(false)}

              {/* Identity on a saved model: model id (renamable) + display name and group. */}
              {!isNew && identityFields}
              {/* An entry pinned to a protocol the dialog cannot edit — a pin outside a custom-like
                group or a client outside the picker's (a Penguin Go row the platform added, a
                vLLM-adapter row in a custom group), or a pin from an older config: said as text.
                Compared canonically so the deprecated bare "openai" spelling (pre-0.4.2 configs)
                is not flagged either, skipped when the protocol picker already represents it,
                and skipped when the value IS what the model would follow anyway — that is this
                group's normal protocol, not a leftover from an older config. */}
              {!isNew &&
                !preset &&
                !showProtocolSelector &&
                form.clientType &&
                form.clientType !== inherited.clientType &&
                canonicalClientType(form.clientType) !== "openai-chat" && (
                  <FieldDescription>{S.models.clientTypeLocked(form.clientType)}</FieldDescription>
                )}

              {/* Details: the limits, the prices and the capability switches — and, when adding,
                the connection overrides and the connectivity test too (foldedSlots). Closed on
                every open; a wrong field inside it opens it. */}
              <DetailsFold open={detailsOpen} onToggle={() => setDetailsOpen((open) => !open)}>
                {isNew && addNote !== undefined && <FieldDescription>{addNote}</FieldDescription>}
                {slotNodes(true)}
              </DetailsFold>
            </FieldGroup>
          </DialogBody>
          <DialogFooter>
            {/* Delete apart from the form's own verbs, at the footer's start; it asks first. */}
            {!isNew && canEdit && (
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={() => setConfirming("remove")}
                className="sm:mr-auto"
              >
                {S.models.remove}
              </Button>
            )}
            <Button type="button" variant="outline" disabled={saving} onClick={requestClose}>
              {S.common.cancel}
            </Button>
            {canEdit && (
              // Add is always pressable, and Save once there is a change: pressing either checks
              // the draft (the kit's Forms pattern). Saving may have to probe the endpoint first
              // (protocol still unset), which is a network round-trip: the label says so.
              <Button
                type="submit"
                disabled={busy || detectingInput !== null || (!isNew && !changed)}
              >
                {busy && <Spinner />}
                {detecting ? S.models.detecting : isNew ? S.models.addAction : S.common.save}
              </Button>
            )}
          </DialogFooter>
        </form>

        {/* The premium-billing warning, over the config dialog: fast mode moves the model onto
            the provider's premium price list while the recorded per-token prices stay standard,
            so the Cost center under-reports it — and on the Anthropic protocol access is a gated
            research preview that answers 429 until granted. */}
        <AlertDialog
          open={confirmingFastMode}
          onOpenChange={(next) => {
            if (!next) setConfirmingFastMode(false);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{S.models.fastModeConfirmTitle}</AlertDialogTitle>
              <AlertDialogDescription>
                {S.models.fastModeConfirmBody}
                {fastProtocol === "anthropic" && <> {S.models.fastModeConfirmPreview}</>}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmingFastMode(false);
                  set({ fastMode: true });
                }}
              >
                {S.common.confirm}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* The confirmation before an action that writes config (set default, use, delete), or a
            save that cancels a running promotion, over the config dialog. Losing the promotion
            or the row is what the destructive action marks. */}
        <DialogPresence when={confirming}>
          {(held, presence) => (
            <AlertDialog
              {...presence}
              onOpenChange={(next) => {
                if (!next) setConfirming(null);
              }}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{CONFIRM_TITLE[held]()}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {CONFIRM_BODY[held](
                      modelLabel,
                      Math.round((promotion ?? 0) * 100),
                      pendingUse.map((target) => target.title),
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
                  <AlertDialogAction
                    variant={held === "remove" || held === "save" ? "destructive" : "default"}
                    onClick={() => {
                      const action = held;
                      setConfirming(null);
                      void submit(action);
                    }}
                  >
                    {held === "remove"
                      ? S.models.remove
                      : held === "save"
                        ? S.common.save
                        : S.common.confirm}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </DialogPresence>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Authorize a new API key for a provider group
// ---------------------------------------------------------------------------

/** Where the dialog is: opening a flow, holding one, waiting on an outcome, or reporting a failure. */
/**
 * `done` exists because the authorization happens in ANOTHER TAB. A toast fired at the moment
 * the poll sees the key would be announced to a window the user is not looking at, and by the
 * time they switch back it has faded — the outcome of the one step they left the app for is the
 * one thing they must not have to guess at. So the dialog stays put and says it instead, and is
 * dismissed deliberately.
 */
type OAuthPhase = "starting" | "ready" | "waiting" | "failed" | "done";

/** How often the redirect flow's outcome is asked for while the user is in the other tab. */
const OAUTH_POLL_MS = 2000;

/**
 * Mint a fresh group key for a provider group by authorizing in the browser: it is written as
 * the group's key, which every model without a key of its own uses.
 *
 * The dialog never handles the key, and never handles the PKCE verifier either: it opens a
 * flow, sends the user to the provider's page, and asks the server how that flow ended. Two
 * routes back — the provider redirects to the server (polled here), or, when that redirect
 * cannot reach the harness, the user carries a one-time code across by hand. The server has
 * the last word on which: it opens a manual flow when the provider would refuse to redirect to
 * the address this page is served from, and the dialog follows the flow it was given.
 */
/** The flow's own refusals: the authorization asked again is the way on, nothing failed. */
const OAUTH_REFUSALS: ReadonlySet<ModelOAuthErrorCode> = new Set([
  "invalid_request",
  "code_rejected",
]);

/**
 * What a flow that ended in an error says: a refusal (or a flow that ran out of time) in its
 * words alone, a failure with 「[报告问题]」 after them.
 */
function oauthFlowError(code: ModelOAuthErrorCode | undefined): ReactNode {
  if (code === undefined) return S.models.oauthTimedOut;
  const text = S.models.oauthErrors[code];
  if (OAUTH_REFUSALS.has(code)) return text;
  return toldNode(text, { what: "a model provider's authorization failed", code, detail: null });
}

function ModelOAuthDialog({
  projectId,
  provider,
  count,
  onClose,
  onApplied,
}: {
  projectId: string;
  provider: ModelProviderInfo;
  /** Models in the group with no key of their own: the ones that will use the new group key. */
  count: number;
  onClose: () => void;
  /** The key landed: how many models use it, and the default model it offers, if any. */
  onApplied: (applied: number, defaultOffer: DefaultModelOffer | undefined) => void;
}) {
  /** The route back the user picked. */
  const [manual, setManual] = useState(false);
  /**
   * Set once a redirect was asked for and the server opened a manual flow: the provider does not
   * redirect to this address (plain HTTP to anything but loopback), so the code is the only way
   * back for as long as the dialog is open, and the switch to the redirect is withdrawn.
   */
  const [redirectRefused, setRedirectRefused] = useState(false);
  /** Whether the flow in hand takes the code by hand rather than through the redirect. */
  const byHand = manual || redirectRefused;
  const [phase, setPhase] = useState<OAuthPhase>("starting");
  const [flow, setFlow] = useState<{ flowId: string; authorizeUrl: string } | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [code, setCode] = useState("");
  /** Submit code pressed with the box empty: said under it until something is typed. */
  const [codeMissing, setCodeMissing] = useState(false);
  const codeId = useId();
  /** How many models use the group key the flow wrote — the sentence the `done` phase reports. */
  const [applied, setApplied] = useState(0);
  /** Bumped to reopen a flow after a failure; switching modes reopens one too (the URL differs). */
  const [attempt, setAttempt] = useState(0);
  // Latest-callback ref: the parent passes an inline arrow, and depending on its identity
  // would tear down and restart the poll interval on every render.
  const onAppliedRef = useRef(onApplied);
  onAppliedRef.current = onApplied;

  // A flow is opened as soon as the dialog shows, so the authorize URL is already in hand
  // when the button is pressed — window.open then runs inside that click's own user
  // activation, which is what keeps a popup blocker out of the way.
  // The effect also runs as the page comes back to the screen: the flow in hand goes on, and one
  // the server opened meanwhile is taken.
  const start = useRef<{ asked: string } | null>(null);
  useEffect(() => {
    const asked = JSON.stringify([projectId, provider.id, manual, attempt]);
    if (start.current?.asked === asked) return;
    // Its own mark: a switch to the code and back asks for the same again.
    const mine = { asked };
    start.current = mine;
    setPhase("starting");
    setFlow(null);
    setError(null);
    setCode("");
    void (async () => {
      try {
        const res = await api.startModelOAuth(projectId, {
          provider: provider.id,
          mode: manual ? "manual" : "callback",
        });
        if (start.current !== mine) return;
        if (!manual && res.mode === "manual") setRedirectRefused(true);
        setFlow(res);
        setPhase("ready");
      } catch (e) {
        if (start.current !== mine) return;
        setError(failureNode(e, { what: "a model provider's authorization could not start" }));
        setPhase("failed");
      }
    })();
  }, [projectId, provider.id, manual, attempt]);

  // Redirect mode: the outcome lands on the server, so this tab only learns of it by asking.
  // A flow that has expired answers 404, which reads the same as never coming back.
  useEffect(() => {
    if (phase !== "waiting" || byHand || flow === null) return;
    let stopped = false;
    const tick = async (): Promise<void> => {
      try {
        const res = await api.getModelOAuthStatus(projectId, flow.flowId);
        if (stopped) return;
        if (res.status === "done") {
          // The server's own count, not the table in hand: `rows` is kept through a rejected
          // save so the user can fix and retry, so it can name models the server never wrote.
          const n = res.applied ?? count;
          setApplied(n);
          setPhase("done");
          onAppliedRef.current(n, res.defaultOffer);
          return;
        }
        if (res.status === "error") {
          setError(oauthFlowError(res.error));
          setPhase("failed");
        }
      } catch {
        if (stopped) return;
        setError(S.models.oauthTimedOut);
        setPhase("failed");
      }
    };
    const timer = window.setInterval(() => void tick(), OAUTH_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [phase, byHand, flow, projectId, count]);

  const openAuthorizePage = (): void => {
    if (flow === null) return;
    window.open(flow.authorizeUrl, "_blank", "noopener,noreferrer");
    if (!byHand) setPhase("waiting");
  };

  const submitCode = async (): Promise<void> => {
    if (flow === null) return;
    if (code.trim() === "") {
      setCodeMissing(true);
      document.getElementById(codeId)?.focus();
      return;
    }
    setPhase("waiting");
    setError(null);
    try {
      const res = await api.submitModelOAuthCode(projectId, flow.flowId, code.trim());
      if (res.ok) {
        const n = res.applied ?? count;
        setApplied(n);
        setPhase("done");
        onAppliedRef.current(n, res.defaultOffer);
        return;
      }
      setError(oauthFlowError(res.error));
      setPhase("failed");
    } catch (e) {
      setError(failureNode(e, { what: "a model provider's authorization code was not taken" }));
      setPhase("failed");
    }
  };

  const primary =
    phase === "failed" ? (
      <Button onClick={() => setAttempt((n) => n + 1)}>{S.models.oauthRetry}</Button>
    ) : byHand ? (
      <Button disabled={flow === null || phase === "waiting"} onClick={() => void submitCode()}>
        {phase === "waiting" && <Spinner />}
        {S.models.oauthSubmitCode}
      </Button>
    ) : (
      <Button disabled={flow === null} onClick={openAuthorizePage}>
        {S.models.oauthAuthorize}
        <ExternalLinkIcon />
      </Button>
    );

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.models.oauthTitle(provider.label)}</DialogTitle>
          <DialogDescription>
            {phase === "done"
              ? S.models.oauthAppliedBody(provider.label, applied)
              : S.models.oauthIntro(provider.label, count)}
          </DialogDescription>
        </DialogHeader>
        {phase === "starting" && (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Spinner />
            {S.models.platformKeyStarting}
          </p>
        )}
        {phase !== "done" && byHand && (
          // The code route: open the page, then paste what it shows.
          <FieldGroup>
            <Button
              variant="outline"
              disabled={flow === null}
              onClick={openAuthorizePage}
              className="self-start"
            >
              {S.models.oauthAuthorize}
              <ExternalLinkIcon />
            </Button>
            <Field data-invalid={codeMissing || undefined}>
              <FieldLabel htmlFor={codeId}>{S.models.oauthCodeLabel}</FieldLabel>
              <Input
                id={codeId}
                required
                value={code}
                aria-invalid={codeMissing || undefined}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (e.target.value.trim() !== "") setCodeMissing(false);
                }}
                className="font-mono"
                autoComplete="off"
              />
              <FieldDescription>{S.models.oauthManualHint}</FieldDescription>
              <FieldError>{codeMissing ? S.models.oauthCodeRequired : null}</FieldError>
            </Field>
          </FieldGroup>
        )}
        {phase === "waiting" && !byHand && (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Spinner />
            {S.models.oauthWaiting}
          </p>
        )}
        {error !== null && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {phase !== "done" && !redirectRefused && (
          <Button
            variant="link"
            size="sm"
            onClick={() => setManual((v) => !v)}
            className="self-start px-0"
          >
            {manual ? S.models.oauthCallbackSwitch : S.models.oauthManualSwitch}
          </Button>
        )}
        <DialogFooter>
          {/* Done is an outcome, not a choice: a "cancel" beside it would offer to undo a key
              that is already written. */}
          {phase === "done" ? (
            <Button variant="outline" onClick={onClose}>
              {S.common.close}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                {S.common.cancel}
              </Button>
              {primary}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
