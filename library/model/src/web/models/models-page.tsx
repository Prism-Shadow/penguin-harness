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
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router";

import type {
  DefaultModelOffer,
  ModelRefDto,
  ModelsResponse,
  ModelsUpdateRequest,
  ProviderConnectionDto,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import {
  Pill,
  Button,
  Card,
  Chevron,
  ChevronFlip,
  ConfirmModal,
  EmptyState,
  FieldError,
  FieldLabel,
  GlyphIcon,
  ICONS,
  ICON_GAP,
  ICON_SIZE,
  Input,
  Modal,
  NAV_FILL,
  NoticeStrip,
  PageFrame,
  PageHeader,
  PasswordInput,
  ProviderLogo,
  ROW_HOVER_BUTTON,
  Segmented,
  Textarea,
  TodoNotice,
  Waiting,
  WallpaperSurface,
  setDragPreview,
  toastInfo,
  toastSuccess,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  S,
  apiErrorText,
  cardBodyClick,
  useDocumentTitle,
  useProject,
  useAuth,
  useLocale,
  useTheme,
  Currency,
  humanizeTokens,
  allGroupKeys,
  discountedPrice,
  groupModelRows,
  isFreeModel,
  sameModelRef,
  userProviderInfo,
  commitModelGroupOrder,
  loadModelGroupOrder,
  saveModelGroupOrder,
  modelTags,
  useUpdateBadges,
  dismissTodo,
  refreshProjectTodos,
  useToolBindings,
  notifyModelsChanged,
  requestDefaultModels,
  toneInk,
  toastApiError,
  toastFailure,
  failureNode,
  toldFailure,
  toldNode,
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
  providerInfo,
  type ModelProviderBridgeAuth,
} from "../../model-catalog/index";

import { groupKeyReaches } from "@prismshadow/penguin-core/model-connection";
import { protocolPathForModel } from "./protocol-path";
import { ProtocolSuffixMenu } from "./older-protocol-suffix";
import {
  detectableBaseUrl,
  displayWidthCh,
  protocolSelectorValue,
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
import { ImportPickList } from "./group-import-picker";
import { applyProviderUpdate, inheritedConnection, type ProviderConnections } from "./connection";

import { usageTargets, type UsageTarget } from "./default-models";
import { cardPriceLine, cardPriceNote } from "./card-price";
import { CONNECT_PARAM } from "../connect-link";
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
import { ModelOAuthDialog } from "./model-oauth-dialog";

import {
  HEADER_BUTTON,
  HEADER_LABEL,
  HEADER_SQUARE,
  groupHeaderActions,
  groupKeyFromEnv,
  groupKeyStored,
  type GroupHeaderAction,
} from "./group-header";

import { GroupBalance } from "./group-balance";
import { DisconnectConfirm, GroupConnection } from "./group-connection";

import { isPinned, usePinnedBalance } from "./balance";
import { TOKENDANCE_PROVIDER_ID, TokenDanceBanner } from "./tokendance-banner";
import { ConnectDefaultOfferConfirm } from "./connect-default-offer";
import {
  detectedEnvKeys,
  keyStatusNote,
  keyStatusText,
  modelLabelOf,
  nextPointers,
  refMapKey,
  rowRef,
  rowToEntry,
  toRow,
  unroutableFix,
  type RowState,
} from "./model-rows";
import { ModelDialog } from "./model-dialog";
import { useHourTick } from "./use-hour-tick";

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

/** Metric tone -> text color classes for the card speed badges. */
const TONE_CLASS: Record<SpeedTone, string> = {
  green: toneInk.success,
  yellow: toneInk.attention,
  red: toneInk.danger,
};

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
  const scheduleOffsetsKey = useMemo(() => {
    if (rows === null) return "";
    const offsets = new Set<number>();
    for (const row of rows) {
      const schedule = row.offPeak ?? catalogEntryFor(row.provider, row.modelId)?.offPeakDiscount;
      if (schedule !== undefined) offsets.add(schedule.utcOffsetMinutes);
    }
    return [...offsets].sort((a, b) => a - b).join(",");
  }, [rows]);
  const hourTick = useHourTick(scheduleOffsetsKey);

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
    setRows(null);
    setLoadError(null);
    // Speed results are keyed by (provider, model_id) only, so another Project's identically
    // named model would inherit a timing measured against a different endpoint and key —
    // drop them along with the rows they annotate whenever the active Project changes.
    setSpeedResults(new Map());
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

  useEffect(() => {
    void load();
  }, [load]);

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
        ? sortModelGroups(
            groupModelRows(rows, query, groupOrder),
            groupSorts,
            new Date(hourTick),
            locale,
          )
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
          // The browser would lift the header's own paint alone — no section edge, its dark
          // fill let through — so the image is the header's opaque chip instead.
          setDragPreview(e);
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
   * One of a group header's actions (group-header.ts decides which, and in what order). Every
   * button keeps an accessible name of "action group" and a title; on a narrow header the ones
   * that carry words drop them and keep their icon.
   */
  const renderGroupAction = (
    group: (typeof groups)[number],
    action: GroupHeaderAction,
    keyStored: boolean,
  ): ReactNode => {
    const { provider } = group;
    switch (action) {
      case "balance":
        return <GroupBalance projectId={projectId} provider={provider} />;
      case "connect":
        // One control: "Not connected", which connects when pressed, or a "Connected" menu (Sync
        // models on Penguin Go, Reconnect, Disconnect); a member reads the status alone.
        return (
          <GroupConnection
            provider={provider}
            connected={keyStored}
            isOwner={isOwner}
            busy={busy}
            actions={{
              onConnect: () => {
                keyLanded.current = false;
                setOauthFor(group.provider.id);
              },
              onSyncModels: () => void syncPlatformModels(),
              onDisconnect: () => setDisconnectFor(group.provider.id),
            }}
          />
        );
      case "speedTest": {
        // One icon for both directions: it starts a run (after the confirmation) and, while
        // its own group's run is going, stops it — the gauge turns into the registry's square in
        // a circle. Every other group's waits its turn.
        const running = speedRunning === group.provider.id;
        const verb = running ? S.models.speedTestStop : S.models.speedTest;
        return (
          <Button
            size="icon"
            variant="ghost"
            className={HEADER_SQUARE}
            disabled={busy || (running ? speedStopping : speedRunning !== null)}
            aria-label={`${verb} ${provider.label}`}
            title={verb}
            onClick={() => (running ? stopSpeedTest() : setSpeedFor(group.provider.id))}
          >
            <GlyphIcon
              d={running ? ICONS.stopCircle : ICONS.gauge}
              size={ICON_SIZE.groupHeaderAction}
            />
          </Button>
        );
      }
      case "addModel":
        // Only the groups that take hand-added models: custom, vLLM, the four gateways that
        // list a fraction of what they serve, and user-defined ones. The rest carry the catalog's
        // presets, which the server enforces too (model_not_addable). An icon, like the speed
        // test and the gear it stands beside.
        return (
          <Button
            size="icon"
            variant="ghost"
            className={HEADER_SQUARE}
            disabled={busy}
            aria-label={`${S.models.addToGroup} ${provider.label}`}
            title={S.models.addToGroup}
            onClick={() => setAddingTo(group.provider.id)}
          >
            <GlyphIcon d={ICONS.plus} size={ICON_SIZE.groupHeaderAction} />
          </Button>
        );
      case "deleteGroup":
        // Whole-group delete, user-defined groups only: a built-in group is catalog identity
        // (its rows delete one by one), a user-defined group exists solely through its rows.
        return (
          <Button
            size="icon"
            variant="ghost"
            className={HEADER_BUTTON}
            disabled={busy}
            aria-label={`${S.models.deleteGroup} ${provider.label}`}
            title={S.models.deleteGroup}
            onClick={() => setDeleteGroupFor(group.provider.id)}
          >
            <GlyphIcon d={ICONS.trash} size={ICON_SIZE.groupHeaderAction} />
            <span className={HEADER_LABEL}>{S.models.deleteGroup}</span>
          </Button>
        );
      case "settings":
        // The gear, icon only like the speed test it stands beside: the pair closes every header
        // at the same right edge. Its menu holds the group's sort, which every member has and a
        // busy page never blocks, and, for the owner, the group's connection settings in full
        // (base URL, key, protocol).
        return (
          <GroupSettingsControl
            provider={provider}
            sort={modelGroupSortOf(groupSorts, group.provider.id)}
            onSort={(sort) => chooseSort(group.provider.id, sort)}
            onSettings={isOwner ? () => setSettingsFor(group.provider.id) : undefined}
            busy={busy}
          />
        );
    }
  };

  /**
   * One group: its header — the collapse button (logo, name, count, chevron, the recommended
   * pill), the star that moves it between the favourites and the collapsible area, and its
   * actions — and its cards.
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
    return (
      // The drop indicator is drawn against the WHOLE group, so "below" reads as
      // after this group and its model cards rather than between the header and
      // its own first card. It needs this wrapper to live in: the section clips
      // its header and cards to the provider's outline.
      // Absolutely positioned, so it costs no layout width and cannot push the
      // header's actions out of a narrow page.
      <div key={group.provider.id} className="relative">
        {drag.dropEdge !== null && (
          <div
            aria-hidden
            className={`pointer-events-none absolute inset-x-0 z-raised h-0.5 rounded-full bg-accent ${
              drag.dropEdge === "above" ? "-top-1.5" : "-bottom-1.5"
            }`}
          />
        )}
        <WallpaperSurface
          data-slot="group"
          data-pinned={pinned || undefined}
          data-clip-surface
          className="rounded-md border border-line bg-surface"
        >
          {/* Group header: collapse button (logo + vendor name + count + chevron) +
              the group's actions on the right, in group-header.ts's order. Actions are
              separate elements because buttons can't nest. The row is a size
              container: the sidebar can narrow it while the viewport remains
              desktop-sized, so labels respond to this row's actual width rather than
              viewport breakpoints. Narrow rows never hide an action — each one keeps
              its icon (with aria-label + title) and only sheds its text. When even the
              icons leave the name too little room to be read whole, the actions move to
              a line of their own below it, as one block: the left cluster's flex
              basis is its content, so a short name is never truncated to keep the
              actions beside it. Only a name wider than the whole row truncates, down to
              a floor, so it is never squeezed to nothing. The row is also the drag
              handle for reordering the group (groupDragProps), and the `group` its star
              shows on. */}
          <div
            {...drag.header}
            data-slot="head"
            className={`group @container flex flex-wrap items-center gap-x-2 bg-control-well pr-1.5 transition-colors duration-150 hover:bg-control-hover${canDrag && !searching ? " cursor-grab" : ""}`}
          >
            {/* The left cluster: the collapse button, sized to what it shows, the star right
                  after it, and the rest of the cluster, which folds the group on a click as the
                  button does (the button is the keyboard's way). */}
            <div className="flex min-w-[10rem] flex-auto items-center">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggleGroup(group.provider.id)}
                className="flex min-w-0 items-center gap-2 py-2 pl-3 pr-2 text-left"
              >
                <ProviderLogo
                  provider={group.provider.id}
                  className="h-5 w-5 shrink-0 text-gray-700 dark:text-gray-300"
                />
                {/* The vendor name is the only thing in this button allowed to take
                    the remaining space, and the only one that truncates. */}
                <span data-slot="name" className="min-w-0 truncate text-sm font-semibold">
                  {group.provider.label}
                </span>
                {/* The count as the model picker's rail writes it: a bare number, with
                    the words kept for assistive tech. */}
                <span
                  aria-hidden
                  data-slot="count"
                  className="shrink-0 text-xs tabular-nums text-gray-400 dark:text-gray-500"
                >
                  {group.rows.length}
                </span>
                <span className="sr-only">{S.models.modelCount(group.rows.length)}</span>
                {/* The chevron follows the name and its count rather than the row's far
                    edge, so it reads as part of the group it folds. */}
                <Chevron open={open} className="text-gray-400" />
                {/* The recommendation rides the collapse bar itself, so it is read with
                    the group's name rather than as a caption floating above the
                    section. `shrink-0` keeps it whole: the vendor name beside it is
                    the element allowed to truncate on a narrow page. */}
                {group.provider.recommended && (
                  // The theme's tag, outlined like the card marks below it: an outline is
                  // enough to make it a tag, and a block of colour on the collapse bar
                  // competes with the vendor name it is endorsing. `attention` asks the
                  // reader to look here, and is the tone nearest the gold this mark has
                  // always worn. It gives way on a narrow row before the name does.
                  <span className="hidden shrink-0 @lg:inline-flex">
                    <Pill tone="attention">{S.models.recommendedGroup}</Pill>
                  </span>
                )}
              </button>
              {/* The favourite star: solid while the group is a favourite (always shown), an
                  outline while it is collapsible (under the fold bar). The sidebar nav's row
                  toggle — flat, shown on the header's hover or its own focus, always where
                  nothing hovers since it is then the only way to move a group — and it keeps
                  its place at rest, so nothing shifts when it shows. A view preference, so
                  members have it too. */}
              <button
                ref={(el) => {
                  if (el === null || lockFocusRef.current !== group.provider.id) return;
                  lockFocusRef.current = null;
                  el.focus();
                  // A group that lands in the folded (inert) area cannot take focus: the bar
                  // that unfolds it is the nearest place to stand. Read once this commit is
                  // done, since it may be mounting the bar together with the group.
                  if (document.activeElement !== el) {
                    queueMicrotask(() => foldBarRef.current?.focus());
                  }
                }}
                type="button"
                aria-label={`${S.models.pinGroup} ${group.provider.label}`}
                aria-pressed={pinned}
                data-tooltip={pinned ? S.models.unpinGroup : S.models.pinGroup}
                onClick={(e) => {
                  // A keyboard toggle follows its group into the other area (lockFocusRef).
                  if (e.currentTarget.matches(":focus-visible")) {
                    lockFocusRef.current = group.provider.id;
                  }
                  savePins(withModelGroupPinned(groupPins, group.provider.id, !pinned));
                }}
                className={`${ROW_HOVER_BUTTON} hover:text-fg [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100`}
              >
                <GlyphIcon d={ICONS.star} size={ICON_SIZE.iconButton} filled={pinned} />
              </button>
              <span
                aria-hidden
                className="min-w-0 flex-auto self-stretch"
                onClick={() => toggleGroup(group.provider.id)}
              />
            </div>
            {actions.length > 0 && (
              <div className="ml-auto flex shrink-0 items-center gap-2 py-1">
                {actions.map((action) => (
                  <Fragment key={action}>{renderGroupAction(group, action, keyStored)}</Fragment>
                ))}
              </div>
            )}
          </div>

          {/* Expand/collapse: grid-template-rows goes between 0fr and 1fr — no need to
              measure content height. The grid carries the theme's layout motion, which
              decides how the fold moves (and stills it under reduced motion). The clip is on
              the grid's own box, not on the row inside it: between 0fr and 1fr the box gets f
              of the content's height but the row only f² of it, so a body clipped at the row
              vanished ahead of the space it left, a blank band under it (CollapsibleSection
              has the same fix). Content stays in the DOM while collapsed (height is 0), so
              both directions animate. The section keeps its own head rather than being a
              CollapsibleSection: the head is the group's drag handle and a size container,
              and its chevron follows the group's name. */}
          <div
            data-layout-motion
            className={`grid overflow-clip ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
          >
            {/* inert while collapsed: a card with zero height shouldn't still be Tab-focusable or clickable. */}
            <div className="min-h-0" inert={!open}>
              <div
                data-slot="cards"
                className={`grid grid-cols-1 gap-2 border-t border-gray-200 p-3 transition-opacity duration-200 sm:grid-cols-2 lg:grid-cols-3 dark:border-gray-800 ${open ? "opacity-100" : "opacity-0"}`}
              >
                {group.rows.length === 0 ? (
                  // An empty group only ever occurs for custom (always shown when there's no search query, to host the add entry point).
                  <p className="col-span-full py-1 text-center text-xs text-gray-400 dark:text-gray-500">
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
              </div>
            </div>
          </div>
        </WallpaperSurface>
      </div>
    );
  };

  /** The two areas (model-group-pins.ts), each in the page's group order. */
  const layout = modelGroupLayout(groups, (group) => group.provider.id, groupPins, {
    searching,
    folded: groupsFolded,
  });

  return (
    <PageFrame>
      {/* The header holds search, the owner-only catalog pair — "Add new models" and "Restore
          defaults" — and the pair of create buttons: the AI path and the group form, offered side
          by side (per-model entry points still live in each group header); on narrow screens the
          search takes its own row and the actions wrap below it, with a fixed search width at >=sm.
          A member reads why nothing here is editable behind the title's "?". */}
      <PageHeader
        title={S.models.title}
        info={isOwner ? undefined : S.models.readOnlyHint}
        actions={
          <>
            <div className="w-full shrink-0 sm:w-56">
              <Input
                size="sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={S.models.searchPlaceholder}
              />
            </div>
            {/* Every default at once: chat, the multimodal operations and the tools. */}
            <Button size="sm" onClick={requestDefaultModels}>
              {S.defaultModels.title}
            </Button>
            {/* "Add new models" appears only while new presets are actually waiting, and the
                accent says so — adding nothing is a no-op, and a permanent button spent the
                header's width on one. That is also why the dot is gone: it marked this button as
                the end of the models trail, and on a button that exists only when the trail does,
                it would be lit every time it was seen. The sr-only sentence stays, folding what is
                waiting into the accessible name in the wording the trail carried down. It
                follows what is waiting, not the trail: dismissing the notice puts the dot down
                and leaves this button, or those presets could never be added again short of
                "Restore defaults". Owner-only — the gate never raises this for a member. */}
            {isOwner && presetDelta && presetHost && (
              <AddNewModelsButton
                onOpen={() => setSyncConfirmOpen(true)}
                disabled={busy || rows === null}
                note={syncNote}
              />
            )}
            {/* Always there for the owner, and quiet: it resets the whole model configuration
                but the API keys, so it waits behind a danger confirmation that says so. */}
            {isOwner && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setRestoreOpen(true)}
                disabled={busy || rows === null}
              >
                {S.models.restoreDefaults}
              </Button>
            )}
            {isOwner && (
              <AiCreateButtons
                size="sm"
                // Only the form needs the table: AddGroupDialog is mounted behind `rows`, so
                // without it the manual button would be a dead click. The AI path is left live
                // precisely because a failed load is one of the things it can repair.
                manualDisabled={rows === null}
                onAi={() => setAiAddOpen(true)}
                onManual={() => setAddGroupOpen(true)}
              />
            )}
          </>
        }
      >
        {/* Last stop on the Models trail, in the one shape all four dismissible trails use:
            directly under the title, naming what is waiting, carrying the add itself, and
            carrying the way down for someone who has looked and decided to stay off the
            catalog. Only new presets are counted (catalog-sync.ts): a stored model that differs
            from the catalog may be the user's own edit, and nothing offers to put it back. The
            toolbar's "Add new models" runs the same add directly. */}
        {isOwner && todo && (
          <TodoNotice
            text={syncNote}
            actionLabel={S.todo.updateNow}
            busy={syncing}
            onAction={() => setSyncConfirmOpen(true)}
            dismissLabel={S.todo.dismiss}
            onDismiss={() => dismissTodo(projectId, "models", todo.signature)}
          />
        )}
      </PageHeader>

      {/* Above every group, while the TokenDance group has models but no key: its own connect
          flow, pitched as the way to skip setting keys by hand. */}
      {isOwner && showTokenDanceBanner && (
        <TokenDanceBanner
          onConnect={() => {
            keyLanded.current = false;
            setOauthFor(TOKENDANCE_PROVIDER_ID);
          }}
        />
      )}

      {rows === null ? (
        <Waiting rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={S.models.empty}
          action={
            isOwner && <Button onClick={() => setAddingTo("custom")}>{S.models.addCustom}</Button>
          }
        />
      ) : groups.length === 0 ? (
        <EmptyState title={S.models.noSearchResults} />
      ) : (
        // ui-library: the model library as a whole — its groups, their heads and their cards, the
        // bar folding the rest of the groups away and Add group.
        <div className="ui-library space-y-3">
          {layout.shown.map(renderGroup)}
          {layout.fold !== null && (
            <>
              {/* The bar that folds the collapsible groups away, the sidebar nav's toggle with
                  the count of what it holds. It stands above them, so it stays put while they
                  open and close. A search shows every match and no bar (modelGroupLayout). */}
              <button
                ref={foldBarRef}
                type="button"
                data-slot="fold"
                aria-expanded={!layout.fold.folded}
                aria-controls="models-collapsible-groups"
                onClick={toggleGroupsFolded}
                className={`flex h-6 w-full items-center justify-center ${ICON_GAP.tight} rounded-md ${NAV_FILL.selected} text-xs text-fg-subtle transition-colors duration-150 hover:bg-fg/10 hover:text-fg`}
              >
                {S.models.foldedGroups(layout.fold.groups.length)}
                <ChevronFlip up={!layout.fold.folded} />
              </button>
              {/* The fold: the nav's height tween, groups kept mounted but inert while folded,
                  clipped on the grid's box rather than its row (the blank-band fix above). Its
                  own bottom padding, not the list's gap, spaces it from what follows, so a
                  folded area adds no second gap under the bar. */}
              <div
                id="models-collapsible-groups"
                data-layout-motion
                className={`mb-0 grid overflow-clip ${layout.fold.folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}
              >
                <div className="min-h-0" inert={layout.fold.folded}>
                  <div
                    className={`space-y-3 pb-3 transition-opacity duration-200 ${layout.fold.folded ? "opacity-0" : "opacity-100"}`}
                  >
                    {layout.fold.groups.map(renderGroup)}
                  </div>
                </div>
              </div>
            </>
          )}
          {isOwner && query.trim() === "" && (
            // "Add group" (user-defined group): hidden while searching (the group list itself is being filtered).
            <button
              type="button"
              data-slot="add"
              onClick={() => setAddGroupOpen(true)}
              className="w-full rounded-md border border-dashed border-gray-300 px-3 py-2.5 text-sm text-gray-500 transition-colors hover:border-gray-400 hover:text-gray-700 dark:border-gray-700 dark:text-gray-400 dark:hover:border-gray-600 dark:hover:text-gray-200"
            >
              ＋ {S.models.addGroup}
            </button>
          )}
        </div>
      )}

      {loadError && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{loadError}</p>}

      {disconnectFor !== null && (
        <DisconnectConfirm
          host={{ projectId, adopt, setBusy }}
          provider={providerInfo(disconnectFor) ?? userProviderInfo(disconnectFor)}
          busy={busy}
          onClose={() => setDisconnectFor(null)}
        />
      )}

      {rows && settingsFor !== null && (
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
        />
      )}

      {/* NOT gated on `rows`, unlike its neighbours. This dialog outlives a table reload: it
          stays open after the key lands to report the outcome, and `load()` blanks `rows` on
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
              if (keyLanded.current) void load();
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
              // `load` also drops this Project's speed results — measurements that cost real API
              // quota and live only in page memory — and a cancelled flow changed nothing.
              if (keyLanded.current) void load();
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
      {projectId && rows && defaultOffer !== null && (
        <ConnectDefaultOfferConfirm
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

      {rows && deleteGroupFor !== null && (
        <ConfirmModal
          open
          title={S.models.deleteGroupTitle}
          tone="danger"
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
          confirmLabel={S.common.delete}
          cancelLabel={S.common.cancel}
        >
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {/* Offered on user-defined groups only, whose display info is always synthesized. */}
            {S.models.deleteGroupConfirm(
              userProviderInfo(deleteGroupFor).label,
              rows.filter((r) => r.provider === deleteGroupFor).length,
            )}
          </p>
        </ConfirmModal>
      )}

      {/* The add, confirm-first from both entries — the header button and the notice: the
          body is what an add does and leaves alone, over the list of exactly what it adds. */}
      {presetDelta && syncConfirmOpen && presetHost && (
        <AddNewModelsConfirm
          host={presetHost}
          title={S.todo.modelsConfirmTitle(presetDelta.count)}
          items={presetDelta.items}
          busy={syncing}
          setSyncing={setSyncing}
          onClose={() => setSyncConfirmOpen(false)}
        />
      )}

      {/* Restore defaults: it rewrites every built-in model, so the body says, item by item,
          what goes back to the catalog and what is kept, and that it is final. */}
      {restoreOpen && presetHost && (
        <RestoreDefaultsConfirm
          host={presetHost}
          busy={syncing}
          setSyncing={setSyncing}
          onClose={() => setRestoreOpen(false)}
        />
      )}

      {speedFor !== null && (
        <Modal open title={S.models.speedTestTitle} onClose={() => setSpeedFor(null)}>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {S.models.speedTestConfirm(rows?.filter((r) => r.provider === speedFor).length ?? 0)}
          </p>
          {/* This dialog builds its action row in the body rather than through Modal's
              `footer`, so it carries the footer's sm rung itself. */}
          <div className="mt-4 flex justify-end gap-2">
            <Button size="sm" onClick={() => setSpeedFor(null)}>
              {S.common.cancel}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                const id = speedFor;
                setSpeedFor(null);
                if (id) void runSpeedTest(id);
              }}
            >
              {S.models.speedTestStart}
            </Button>
          </div>
        </Modal>
      )}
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
          examples={S.models.aiAddExamples}
          tail={S.models.aiAddTail(projectId)}
          agents={agents}
        />
      )}

      {rows && addGroupOpen && (
        <AddGroupDialog
          projectId={projectId}
          rows={rows}
          onClose={() => setAddGroupOpen(false)}
          onManual={(name) => {
            setAddGroupOpen(false);
            setAddingTo(name);
          }}
          onImport={importGroup}
        />
      )}

      {rows && (addingTo !== null || editingRow) && (
        <ModelDialog
          projectId={projectId}
          row={addingTo !== null ? null : (editingRow ?? null)}
          addProvider={addingTo ?? "custom"}
          movedToCustom={editingMovedToCustom}
          existingRefs={rows.map(rowRef)}
          providers={providers}
          detectedEnvKeys={envKeysDetected}
          currency={currency}
          canEdit={isOwner}
          isDefault={editingRow !== undefined && sameModelRef(rowRef(editingRow), defaultModel)}
          isVisionModel={editingRow !== undefined && sameModelRef(rowRef(editingRow), visionModel)}
          usage={usageOf(editingRow)}
          usageBusy={toolBindings.busy}
          openAt={null}
          usedTokens={undefined}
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
        />
      )}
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
 *   action becomes "import N models", held while nothing is ticked. That one hands the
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
 * nothing persists until a listing succeeded or ids were typed and added. A name the rule
 * refuses, or one already taken, is said under the field as it is typed, and holds both actions
 * until it is fixed. Closing the dialog with anything typed asks first; nothing closes it while
 * an import is running.
 */
function AddGroupDialog({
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
}) {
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
  /** What is wrong with the name as typed; an empty one is only marked required. */
  const nameError =
    trimmed === ""
      ? null
      : !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(trimmed)
        ? S.models.groupNameInvalid
        : MODEL_PROVIDERS.some((p) => p.id === trimmed) || rows.some((r) => r.provider === trimmed)
          ? S.models.groupNameExists
          : null;
  const nameValid = trimmed !== "" && nameError === null;

  const confirmCreate = () => {
    if (nameValid) onManual(trimmed);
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
    if (!nameValid || clientType === null) return;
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
    if (!nameValid || clientType === null || list === null || list.picked.size === 0) return;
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
    if (!nameValid || clientType === null || typed.ids.length === 0) return;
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
   * An import needs an endpoint: a blank base URL holds Import and Detect, and is said under the
   * field once something is typed (the other required base URL fields' rule).
   */
  const baseUrlMissing = baseUrl.trim() === "";
  const baseUrlError = form.dirty && baseUrlMissing ? S.models.baseUrlRequired : null;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const suffixLabel =
    clientType === null ? S.models.protocolUnset : protocolPathForModel(trimmed, clientType);

  return (
    <Modal
      open
      title={S.models.addGroupTitle}
      onClose={requestClose}
      // The group settings' width: the group's base URL and its protocol path read whole.
      widthClass="sm:max-w-3xl"
      footer={
        <>
          <Button size="sm" disabled={busy} onClick={requestClose}>
            {S.common.cancel}
          </Button>
          {mode === "create" ? (
            <Button size="sm" variant="primary" disabled={!nameValid} onClick={confirmCreate}>
              {S.common.confirm}
            </Button>
          ) : (
            // The import actions exist only once the protocol is determined (detected or
            // hand-picked): before that there is nothing meaningful to run. Fetch the list
            // first; once it is on screen, import what is ticked. Once a listing came to
            // nothing, the typed ids are what the dialog saves, and Fetch stays beside that
            // action as a retry.
            clientType !== null &&
            (list === null ? (
              manualOpen ? (
                <>
                  <Button
                    size="sm"
                    disabled={busy || !nameValid || baseUrlMissing}
                    onClick={() => void fetchList()}
                  >
                    {S.models.groupImportFetch}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy || !nameValid || baseUrlMissing || typed.ids.length === 0}
                    onClick={() => void runManual()}
                  >
                    {S.models.groupManualAdd(typed.ids.length)}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy || !nameValid || baseUrlMissing}
                  onClick={() => void fetchList()}
                >
                  {S.models.groupImportFetch}
                </Button>
              )
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={busy || !nameValid || list.picked.size === 0}
                // Fetch and Import are one button in one place, and the list lands within a
                // double-click: the second click of a double-click on Fetch must not import.
                // A keyboard press reports detail 0 and a single click 1.
                onClick={(e) => {
                  if (e.detail <= 1) void runImport();
                }}
              >
                {S.models.groupImportPicked(list.picked.size)}
              </Button>
            ))
          )}
        </>
      }
    >
      <div className="space-y-3">
        <div className="block">
          <Input
            size="sm"
            label={S.models.groupNameLabel}
            info={S.models.addGroupDesc}
            infoLabel={S.models.groupNameLabel}
            required
            value={name}
            invalid={nameError !== null}
            onChange={(e) => form.patch({ name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && mode === "create") confirmCreate();
            }}
            placeholder={S.models.groupNameHint}
            className="font-mono"
            autoFocus
          />
          {nameError && <FieldError>{nameError}</FieldError>}
        </div>
        <Segmented
          cols={2}
          options={[
            { value: "create", label: S.models.groupModeCreate },
            { value: "import", label: S.models.groupModeImport },
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === "import" && (
          <>
            <PasswordInput
              size="sm"
              label={S.models.apiKey}
              value={apiKey}
              // Locked while a fetch or save runs, like the base URL: the request speaks with
              // this key, and the list it brings back answers for it.
              disabled={busy}
              onChange={(e) => {
                form.patch({ apiKey: e.target.value });
                setError(null);
              }}
              className="font-mono"
              autoComplete="off"
              placeholder={S.models.groupImportKeyHint}
            />
            {/* Base URL with the detect action at its top-right and the in-field protocol
                picker — the add-model dialog's idiom, so the two flows read as one. */}
            <div className="block">
              <span className="mb-1 flex items-baseline justify-between gap-2">
                <FieldLabel required block={false}>
                  {S.models.baseUrl}
                </FieldLabel>
                <Button
                  variant="link"
                  size="sm"
                  loading={detecting}
                  disabled={busy || baseUrlMissing}
                  onClick={() => void detect()}
                  title={baseUrlMissing ? S.models.detectNeedsBaseUrl : S.models.detectProtocolHint}
                  data-tooltip-extra
                  className="shrink-0"
                >
                  {detecting ? S.models.detecting : S.models.detectProtocol}
                </Button>
              </span>
              <div className="relative">
                <Input
                  size="sm"
                  aria-label={S.models.baseUrl}
                  required
                  value={baseUrl}
                  disabled={busy}
                  invalid={baseUrlError !== null}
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
                  style={{ paddingRight: `calc(${displayWidthCh(suffixLabel)}ch + 2.25rem)` }}
                  title={S.models.baseUrlSuffixTitle}
                  placeholder={S.models.baseUrlEnterHint}
                />
                <div className="absolute inset-y-0 right-1 flex items-center">
                  <ProtocolSuffixMenu
                    value={clientType}
                    path={suffixLabel}
                    detecting={detecting}
                    tone={detectFailed ? "warn" : null}
                    disabled={busy}
                    onPick={pickProtocol}
                  />
                </div>
              </div>
              {baseUrlError && <FieldError>{baseUrlError}</FieldError>}
            </div>
            {/* Above the model-ID box, which a failed listing's words point down to. */}
            {error && <FieldError>{error}</FieldError>}
            {list !== null && (
              <ImportPickList
                ids={list.ids}
                picked={list.picked}
                disabled={busy}
                onChange={(picked) => setListing({ ...list, picked })}
              />
            )}
            {list === null && manualOpen && (
              // The manual path: the connection test at the label's right, like Detect above.
              <div className="block">
                <span className="mb-1 flex items-baseline justify-between gap-2">
                  <FieldLabel required block={false}>
                    {S.models.groupManualIds}
                  </FieldLabel>
                  <Button
                    variant="link"
                    size="sm"
                    loading={testing}
                    disabled={busy || testing || baseUrlMissing || typed.ids.length === 0}
                    onClick={() => void runManualTest()}
                    className="shrink-0"
                  >
                    {testing ? S.models.testing : S.models.testConnection}
                  </Button>
                </span>
                <Textarea
                  aria-label={S.models.groupManualIds}
                  required
                  mono
                  rows={4}
                  value={typedIds}
                  disabled={busy}
                  hint={S.models.groupManualHint}
                  onChange={(e) => form.patch({ typedIds: e.target.value })}
                />
              </div>
            )}
            {importing !== null && (
              <p className="text-xs text-gray-500 dark:text-gray-400">{importing}</p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Model card
// ---------------------------------------------------------------------------

/**
 * Card: display name + lifetime Token spend + status badges; context / pricing / key status folded
 * into one line of small text; group speed-test results (TTFT / TPS, tone-colored) ride the
 * title row's right edge. All three lines are one click target opening the config dialog (the
 * model homepage link lives in there); a row whose model id its group cannot route adds a
 * warning strip below them, which carries its own action and therefore its own click target. A
 * click anywhere else on the card opens the dialog as well.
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
  /** Shared epoch-ms reading from useHourTick so price, badge, and sort stay aligned. */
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
  const discount = useMemo(() => discountedPrice(row, new Date(hourTick)), [row, hourTick]);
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
  /**
   * Every standing mark this row carries (model-tags.ts, shared with the model picker's rows),
   * in one horizontal row of its own.
   *
   * They had been sharing the title's line, where each was width the model's NAME had to give
   * up — a long name truncated to make room for a mark that could have been read anywhere. A
   * row of their own costs one line and gives the name the whole of the first.
   */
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

  // Text prices, a slot showing a modality's price where its text price is 0, and the hover note
  // listing the modality prices where it adds to the line (card-price.ts).
  const priceLine = cardPriceLine(shownPrice, currency);
  const modalityNote =
    row.modalityPrices !== undefined ? cardPriceNote(shownPrice, currency) : undefined;
  const meta: ReactNode[] = [
    row.contextWindow ? humanizeTokens(Number(row.contextWindow)) : null,
    // Three prices (cache read / cache write / output); units are explained in the config dialog, not repeated on the card.
    // One price, the one being billed right now. What the row would cost without the promotion
    // answers no question a reader of this list is asking, and spending the meta line's width
    // on it pushes out the figures that do.
    priced ? (
      <span
        data-slot="price"
        // The note adds to what the line shows (the modality prices), so it opens on full text.
        {...(modalityNote !== undefined
          ? { "data-tooltip": modalityNote, "data-tooltip-extra": "" }
          : {})}
      >
        {priceLine}
      </span>
    ) : null,
    // Key status (see keyStatusText): the mask of the key the model is used with — its own, its
    // group's or a detected env fallback's — a plain "configured" for a key typed but not yet
    // saved, or "not configured". An inherited key says where it comes from on hover only: the
    // line reads the same whatever the source, and the source is a detail.
    keyNote !== undefined ? (
      <span data-slot="state" data-tooltip={keyNote}>
        {keyStatusText(row, group)}
      </span>
    ) : (
      <span data-slot="state">{keyStatusText(row, group)}</span>
    ),
  ].filter((v) => v !== null);

  const speedBadges =
    speed === "pending" ? (
      <span className="shrink-0 text-xs text-gray-400">{S.models.speedPending}</span>
    ) : speed?.skipped !== undefined ? (
      <span
        className="shrink-0 text-xs text-fg-subtle"
        data-tooltip={speed.skipped}
        data-tooltip-extra
      >
        {S.models.speedSkipped}
      </span>
    ) : speed?.ok && row.chatEligible === false && speed.latencyMs !== undefined ? (
      // A tool model is not chatted with: one reading, how long its request took, in the plain
      // ink (what is fast differs by job, so no colour grades it).
      <span
        className="flex shrink-0 items-center gap-1 text-xs font-medium text-fg-muted"
        data-tooltip={S.models.latencyTitle}
      >
        <GlyphIcon d={ICONS.clock} size={11} />
        {formatLatency(speed.latencyMs)}
      </span>
    ) : speed ? (
      speed.ok ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
          {speed.ttftMs !== undefined && (
            <span
              className={`flex items-center gap-1 ${TONE_CLASS[ttftTone(speed.ttftMs)]}`}
              data-tooltip={S.models.ttftTitle}
            >
              <GlyphIcon d={ICONS.clock} size={11} />
              {Math.round(speed.ttftMs)}ms
            </span>
          )}
          {speed.tps !== undefined && (
            <span
              className={`flex items-center gap-1 ${TONE_CLASS[tpsTone(speed.tps)]}`}
              data-tooltip={S.models.tpsTitle}
            >
              <GlyphIcon d={ICONS.zap} size={11} />
              {speed.tps} tok/s
            </span>
          )}
        </span>
      ) : (
        <span
          className="shrink-0 text-xs font-medium text-red-600 dark:text-red-400"
          data-tooltip={speed.message}
          data-tooltip-extra
        >
          {S.models.speedFailed}
        </span>
      )
    ) : null;
  return (
    // The card is a box holding the button rather than being one: the routing warning below
    // carries an action of its own, and buttons cannot nest (the group header solves the same
    // problem the same way). A click on the rest of the box opens the dialog too
    // (lib/card-open.ts). The flush Card contains the warning strip inside its corners.
    <Card
      data-slot="card"
      padding="none"
      interactive
      onClick={cardBodyClick(onOpen)}
      className="flex w-full flex-col"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-1 flex-col gap-1 px-3 py-2.5 text-left"
      >
        {/* 1. What the model is called — the name alone. The upstream id used to share this row,
            but it is a detail you go looking for rather than one you scan by, and it is a click
            away in the config dialog; the width it was taking now belongs to the name. */}
        <span className="flex w-full min-w-0 items-baseline gap-2">
          <span data-slot="name" className="min-w-0 flex-1 truncate text-sm font-medium">
            {modelLabelOf(row.displayName, row.modelId)}
          </span>
          {/* What this model has spent over its whole life, on the row's right edge. Recessive by
              design — grey, on the small rung below the name: it is context for a name you are
              scanning past, not a figure the page is about. A model that has never run shows
              nothing rather than a zero, which would read as a measurement instead of an
              absence. */}
          {usedTokens !== undefined && usedTokens > 0 && (
            <span
              className="shrink-0 text-xs tabular-nums text-gray-400 dark:text-gray-500"
              data-slot="meta"
              data-tooltip={S.models.usedTokensTitle}
            >
              {S.models.usedTokens(humanizeTokens(usedTokens))}
            </span>
          )}
        </span>
        {/* 2. Every standing mark, on one row of its own (see `tags`). The row is rendered even
            when empty: most models carry no mark at all, and letting it collapse would leave the
            grid ragged — cards in the same row of a two-column grid stretch to the tallest, so an
            absent line shows up as uneven padding rather than as a shorter card. Its height is
            the tags' own — an empty row holds one invisible tag, which is that height in every
            theme — so a card with marks and a card without are exactly as tall. */}
        <span data-slot="tags" className="flex w-full flex-wrap items-center gap-1">
          {tags.map((tag) => (
            <Pill key={tag.key} tone={tag.tone} tooltip={tag.title}>
              {tag.label}
            </Pill>
          ))}
          {tags.length === 0 && (
            <span aria-hidden className="invisible flex">
              <Pill>&nbsp;</Pill>
            </span>
          )}
        </span>
        {/* 3. Meta line: the truncating text takes the flexible space; speed badges keep their own
            non-shrinking slot on the right so the numbers never wrap or get pushed out. */}
        <span className="flex w-full items-center gap-1.5">
          <span
            data-slot="meta"
            className="min-w-0 flex-1 truncate text-xs text-gray-400 dark:text-gray-500"
          >
            {meta.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && " · "}
                {part}
              </Fragment>
            ))}
          </span>
          {speedBadges}
        </span>
      </button>
      {/* The routing warning and its way out (see unroutableFix): the move the config dialog's
          own button performs, so the owner lands where the problem is fixed rather than on a
          second explanation. */}
      {fix !== null && (
        <NoticeStrip
          tone="attention"
          className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs"
        >
          <span className="min-w-0">{S.models.vendorRowUnroutable}</span>
          {onMoveToCustom && (
            <Button size="sm" className="shrink-0" onClick={onMoveToCustom}>
              {S.models.moveToCustomGroup}
            </Button>
          )}
        </NoticeStrip>
      )}
    </Card>
  );
}
