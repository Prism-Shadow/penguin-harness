/**
 * Model and thinking management controller for `runTui`:
 * - `/model` (`Ctrl+L`) picker (chat-eligible ready models + always-visible Add/connect, `Ctrl+S` project default)
 * - `/scoped-models` session-local per-Project cycle scope multi-toggle & quick reset
 * - `/login`, `/logout`, `/default` setup wizards backed by `runModelSetup`
 * - Safe pending-session activation vs live-session `POST /switch-model` via `launch`
 * - `cycle-model` (`+1` / `-1`, respecting session scope) and `cycle-thinking` keyboard intents
 * - Serialized `/thinking` updates and interactive thinking picker
 */
import {
  DEFAULT_CHAT_THINKING_LEVELS,
  type DefaultChatThinkingLevel,
} from "@prismshadow/penguin-core";
import type { Messages, ModelsResponse, ServerClient } from "@prismshadow/penguin-server/cli";
import { checkModelReadinessNotice } from "@prismshadow/penguin-cli-runtime/interactive/bootstrap";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import {
  formatThinkingOutcome,
  resolveThinkingModelDetails,
} from "@prismshadow/penguin-cli-runtime/interactive/slash-commands";
import type { ThinkingOutcome } from "@prismshadow/penguin-cli-runtime/interactive/types";
import { projectModels } from "@prismshadow/penguin-cli-runtime/server-session";
import {
  formatModelLabel,
  type ModelTarget,
  type SwitchModelCommandResult,
} from "@prismshadow/penguin-cli-runtime/switch-model-command";
import {
  appliedOnModel,
  thinkingChoices,
  type ModelThinkingFacts,
  type ThinkingCommandResult,
} from "@prismshadow/penguin-cli-runtime/thinking-command";
import type { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import {
  activeModelLabel,
  activeModelTarget,
  activeThinkingDisplay,
  lookupActiveModelThinking,
  resolveThinkingLevels,
  type ScreenSyncController,
} from "./chrome.js";
import type { TuiCopy } from "./copy.js";
import type { LaunchController } from "./launch.js";
import { runModelSetup } from "./model-setup.js";
import { buildModelPickerOptions, buildThinkingPickerOptions } from "./pickers.js";
import {
  buildScopedModelsPickerOptions,
  createScopedModelsStore,
  isReadyChatModel,
  readyChatModels,
  scopedModelItemId,
  type ScopedModelsStore,
} from "./scoped-models.js";
import type { NoticeTone, PenguinTuiScreen, ScreenLocale, TranscriptItem } from "./screen/types.js";
import type { SettingsChildPicker } from "./settings-menu.js";

/** Signature matching `runModelSetup` from `./model-setup.js`. */
export type ModelSetupRunner = (opts: {
  screen: PenguinTuiScreen;
  client: ServerClient;
  projectId: string;
  locale: ScreenLocale;
  isCurrent: () => boolean;
  mode: "login" | "logout" | "default";
  target?: { provider: string; modelId: string };
}) => Promise<{ provider: string; modelId: string } | null>;

export interface ModelActionsDeps {
  readonly locale: ScreenLocale;
  readonly t: Messages;
  readonly copy: TuiCopy;
  readonly launch: LaunchController;
  readonly chrome: ScreenSyncController;
  readonly getScreen: () => PenguinTuiScreen | undefined;
  readonly getSession: () => InteractiveSession;
  readonly getTranscript: () => Transcript;
  readonly getCachedModels: () => ModelsResponse | undefined;
  readonly setCachedModels: (models: ModelsResponse | undefined) => void;
  readonly getGeneration: () => number;
  readonly isLeaving: () => boolean;
  readonly isApprovalActive: () => boolean;
  readonly guardOverlayAllowed: () => boolean;
  readonly nextOverlayToken: () => number;
  readonly isOverlayCurrent: (gen: number, token: number) => boolean;
  readonly addNotice: (text: string, tone?: NoticeTone) => void;
  readonly flashNotice?: (text: string, tone?: NoticeTone) => void;
  readonly addErrorNotice: (err: unknown) => void;
  readonly modelSetupRunner?: ModelSetupRunner;
  readonly scopedModels?: ScopedModelsStore;
}

export interface ModelActionsController {
  refreshModels(gen: number): Promise<ModelsResponse | undefined>;
  openModelPicker: SettingsChildPicker;
  handleModelCommand(result: SwitchModelCommandResult, gen: number): Promise<void>;
  handleScopedModelsCommand(action: "open" | "reset" | "invalid"): Promise<void>;
  runSetup(
    mode: "login" | "logout" | "default",
    target?: ModelTarget,
    opts?: { readonly activate?: boolean },
  ): Promise<void>;
  handleSwitchModelCommand(result: SwitchModelCommandResult, gen: number): void;
  enqueueActivateModel(
    target: ModelTarget,
    gen: number,
    opts?: { readonly fromSetup?: boolean },
  ): Promise<void>;
  cycleModel(direction: 1 | -1): Promise<void>;
  applyThinking(parsed: ThinkingCommandResult, gen: number): Promise<void>;
  openThinkingPicker: SettingsChildPicker;
  cycleThinking(): Promise<void>;
}

/**
 * Resolves the effective thinking level on the current model (`appliesAs` target when the model
 * constrains the ladder to >= 2 levels and `raw` is unrepresented; otherwise `raw` unchanged).
 */
export function effectiveThinkingLevel(
  thinking: ModelThinkingFacts | undefined,
  raw: string | undefined,
): string | undefined {
  if (raw === undefined || thinkingChoices(thinking) === undefined) return raw;
  return appliedOnModel(thinking, raw) ?? raw;
}

/** Computes the next selectable thinking level on the ladder, wrapping around from the end. */
export function nextThinkingLevel(
  current: string | undefined,
  levels: readonly DefaultChatThinkingLevel[] = DEFAULT_CHAT_THINKING_LEVELS,
): DefaultChatThinkingLevel {
  const ladder = levels.length >= 2 ? levels : DEFAULT_CHAT_THINKING_LEVELS;
  if (current === undefined) return ladder[0]!;
  const idx = ladder.indexOf(current as DefaultChatThinkingLevel);
  return idx < 0 ? ladder[0]! : ladder[(idx + 1) % ladder.length]!;
}

/** Creates the model, credential-wizard, and thinking controller for `runTui`. */
export function createModelActionsController(deps: ModelActionsDeps): ModelActionsController {
  let thinkingTail: Promise<void> = Promise.resolve();
  const scopedModels: ScopedModelsStore = deps.scopedModels ?? createScopedModelsStore();
  const flashNotice = (text: string, tone: NoticeTone = "success"): void => {
    if (deps.flashNotice) {
      deps.flashNotice(text, tone);
    } else {
      deps.addNotice(text, tone);
    }
  };

  const enqueueThinking = (task: () => Promise<void>): Promise<void> => {
    const next = thinkingTail.then(task, task);
    thinkingTail = next.catch(() => undefined);
    return next;
  };

  const refreshModels = async (gen: number): Promise<ModelsResponse | undefined> => {
    const session = deps.getSession();
    const fresh = await projectModels(session.client, session.projectId);
    if (gen !== deps.getGeneration() || deps.isLeaving()) return undefined;
    if (fresh !== undefined) {
      deps.setCachedModels(fresh);
      deps.chrome.refreshCommands();
      deps.chrome.sync();
    }
    return deps.getCachedModels();
  };

  /**
   * Must only run inside `deps.launch.enqueue(...)` so pending-session mutations and live
   * `POST /switch-model` turns never race lazy Session creation or concurrent turns.
   */
  const activateModelNow = async (
    target: ModelTarget,
    gen: number,
    opts: { readonly fromSetup?: boolean } = {},
  ): Promise<void> => {
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    const session = deps.getSession();
    const label = formatModelLabel(target.provider, target.modelId);

    if (deps.launch.isBusy()) {
      deps.addNotice(deps.t.switchModelBusy(), "warning");
      return;
    }

    if (session.session === null) {
      if (session.pending !== null) {
        session.pending.provider = target.provider;
        session.pending.modelId = target.modelId;
      }
      const models = deps.getCachedModels() ?? session.models;
      const readinessNotice = checkModelReadinessNotice(
        models,
        target,
        session.projectId,
        session.client,
        deps.t,
      );
      flashNotice(deps.t.switchModelHeld(label), "success");
      if (readinessNotice !== null) {
        deps.addNotice(readinessNotice, "warning");
      }
      deps.chrome.refreshCommands();
      deps.chrome.sync();
      return;
    }

    if (
      session.session.provider === target.provider &&
      session.session.modelId === target.modelId
    ) {
      if (opts.fromSetup) {
        flashNotice(deps.copy.notices.modelReady(label), "success");
        deps.chrome.sync();
      } else {
        deps.addNotice(deps.copy.notices.modelAlreadyCurrent(label), "muted");
      }
      return;
    }

    await deps.launch.runSwitchModel(target, gen);
  };

  const enqueueActivateModel = (
    target: ModelTarget,
    gen: number,
    opts?: { readonly fromSetup?: boolean },
  ): Promise<void> => deps.launch.enqueue(() => activateModelNow(target, gen, opts));

  const handleSwitchModelCommand = (result: SwitchModelCommandResult, gen: number): void => {
    if (!result.ok) {
      deps.addNotice(deps.t.error(deps.t.switchModelUsage()), "error");
      return;
    }
    if (result.target === null) {
      const label = activeModelLabel(deps.getSession(), deps.getCachedModels(), deps.t);
      deps.addNotice(deps.t.switchModelCurrent(label), "info");
      return;
    }
    void enqueueActivateModel(result.target, gen);
  };

  const runSetup = async (
    mode: "login" | "logout" | "default",
    target?: ModelTarget,
    opts?: { readonly activate?: boolean },
  ): Promise<void> => {
    const screen = deps.getScreen();
    if (!screen || !deps.guardOverlayAllowed()) return;
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.copy.notices.busyCannotRun(`/${mode}`), "warning");
      return;
    }

    const gen = deps.getGeneration();
    const token = deps.nextOverlayToken();
    const session = deps.getSession();
    const runner = deps.modelSetupRunner ?? runModelSetup;
    const isCurrent = (): boolean => deps.isOverlayCurrent(gen, token);
    // Route wizard-emitted notices into `localNotices` so subsequent `chrome.sync()`
    // transcript projections preserve them instead of overwriting direct `upsertItem` calls.
    const wizardScreen: PenguinTuiScreen = new Proxy(screen, {
      get(targetObj, prop, receiver) {
        if (prop === "upsertItem") {
          return (item: TranscriptItem): void => {
            if (item.kind === "notice") {
              if (isCurrent()) {
                const tone = item.tone ?? "info";
                if (mode === "default" && tone === "success") {
                  flashNotice(item.text, "success");
                } else {
                  deps.addNotice(item.text, tone);
                }
              }
              return;
            }
            targetObj.upsertItem(item);
          };
        }
        const value: unknown = Reflect.get(targetObj, prop, receiver);
        return typeof value === "function" ? value.bind(targetObj) : value;
      },
    });

    let chosen: { provider: string; modelId: string } | null = null;
    try {
      chosen = await runner({
        screen: wizardScreen,
        client: session.client,
        projectId: session.projectId,
        locale: deps.locale,
        isCurrent,
        mode,
        ...(target !== undefined ? { target } : {}),
      });
    } catch (err) {
      if (!deps.isLeaving() && gen === deps.getGeneration()) {
        deps.addErrorNotice(err);
      }
      return;
    }

    if (deps.isLeaving() || gen !== deps.getGeneration()) return;

    await refreshModels(gen);
    if (deps.isLeaving() || gen !== deps.getGeneration()) return;
    deps.chrome.sync();

    if (chosen === null || !isCurrent() || opts?.activate === false) return;
    await enqueueActivateModel(chosen, gen, { fromSetup: true });
  };

  const openModelPicker: SettingsChildPicker = async (parentToken) => {
    const screen = deps.getScreen();
    if (!screen || !deps.guardOverlayAllowed()) return;
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.t.switchModelBusy(), "warning");
      return;
    }

    const gen = deps.getGeneration();
    const token = parentToken ?? deps.nextOverlayToken();
    const models =
      parentToken !== undefined
        ? (deps.getCachedModels() ?? deps.getSession().models)
        : await refreshModels(gen);
    if (!deps.isOverlayCurrent(gen, token)) return;
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.t.switchModelBusy(), "warning");
      return;
    }

    const current = activeModelTarget(deps.getSession(), models);
    const picked = await screen.openPicker(buildModelPickerOptions(models, current, deps.copy));
    if (!deps.isOverlayCurrent(gen, token)) return;
    if (!picked) return "cancelled";

    switch (picked.value.kind) {
      case "switch":
        if (picked.saveDefault === true) {
          await runSetup("default", picked.value.target, { activate: false });
          return;
        }
        void enqueueActivateModel(picked.value.target, gen);
        return;
      case "add":
        if (picked.saveDefault === true) return;
        await runSetup("login");
        return;
    }
  };

  const handleModelCommand = async (
    result: SwitchModelCommandResult,
    gen: number,
  ): Promise<void> => {
    if (!result.ok) {
      deps.addNotice(deps.t.error(deps.t.switchModelUsage()), "error");
      return;
    }
    if (result.target === null) {
      await openModelPicker();
      return;
    }
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.t.switchModelBusy(), "warning");
      return;
    }
    const target = result.target;
    const models = (await refreshModels(gen)) ?? deps.getCachedModels();
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    if (models === undefined) {
      await enqueueActivateModel(target, gen);
      return;
    }
    const row = models.models.find(
      (m) => m.provider === target.provider && m.modelId === target.modelId,
    );
    if (row !== undefined && row.chatEligible === false) {
      deps.addNotice(
        deps.copy.notices.modelNotChatEligible(formatModelLabel(target.provider, target.modelId)),
        "warning",
      );
      return;
    }
    if (row !== undefined && isReadyChatModel(models, row)) {
      await enqueueActivateModel(target, gen);
      return;
    }
    // Keep `/model provider/model` as a direct setup path when the model is unconfigured or lacks a key.
    await runSetup("login", target);
  };

  const handleScopedModelsCommand = async (action: "open" | "reset" | "invalid"): Promise<void> => {
    if (action === "invalid") {
      deps.addNotice(deps.t.error(deps.copy.notices.scopedModelsUsage), "error");
      return;
    }
    const projectId = deps.getSession().projectId;
    if (action === "reset") {
      const cleared = scopedModels.reset(projectId);
      if (cleared) {
        flashNotice(deps.copy.notices.scopedModelsReset, "success");
      } else {
        deps.addNotice(deps.copy.notices.scopedModelsAlreadyAll, "muted");
      }
      return;
    }

    const screen = deps.getScreen();
    if (!screen || !deps.guardOverlayAllowed()) return;

    const gen = deps.getGeneration();
    const token = deps.nextOverlayToken();
    const models = await refreshModels(gen);
    if (!deps.isOverlayCurrent(gen, token)) return;

    const ready = readyChatModels(models);
    if (ready.length === 0) {
      deps.addNotice(deps.copy.notices.noReadyModels, "warning");
      return;
    }

    let changed = false;
    let focusedId: string | undefined;
    let statusHint: string | undefined;

    while (deps.isOverlayCurrent(gen, token)) {
      const current = activeModelTarget(deps.getSession(), models);
      const picked = await screen.openPicker(
        buildScopedModelsPickerOptions({
          models,
          projectId,
          current,
          store: scopedModels,
          copy: deps.copy,
          ...(focusedId !== undefined ? { initialSelectedId: focusedId } : {}),
          ...(statusHint !== undefined ? { statusHint } : {}),
        }),
      );
      if (!deps.isOverlayCurrent(gen, token)) return;
      if (!picked || picked.value.kind === "done") {
        break;
      }
      if (picked.value.kind === "reset") {
        const cleared = scopedModels.reset(projectId);
        if (cleared) {
          flashNotice(deps.copy.notices.scopedModelsReset, "success");
        } else {
          deps.addNotice(deps.copy.notices.scopedModelsAlreadyAll, "muted");
        }
        return;
      }
      const toggleResult = scopedModels.toggle(projectId, picked.value.target, ready);
      focusedId = scopedModelItemId(picked.value.target);
      if (!toggleResult.changed) {
        statusHint = deps.copy.pickers.scopedKeepOneHint;
      } else {
        changed = true;
        statusHint = undefined;
      }
    }

    if (!deps.isOverlayCurrent(gen, token) || !changed) return;
    const effective = scopedModels.effectiveModels(projectId, ready);
    flashNotice(
      effective.scoped
        ? deps.copy.notices.scopedModelsUpdated(effective.models.length, ready.length)
        : deps.copy.notices.scopedModelsReset,
      "success",
    );
  };

  const cycleModel = async (direction: 1 | -1): Promise<void> => {
    const screen = deps.getScreen();
    if (!screen || deps.isLeaving() || deps.isApprovalActive() || screen.hasOverlay()) return;
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.t.switchModelBusy(), "warning");
      return;
    }

    const gen = deps.getGeneration();
    await deps.launch.enqueue(async () => {
      const liveScreen = deps.getScreen();
      if (
        !liveScreen ||
        deps.isLeaving() ||
        gen !== deps.getGeneration() ||
        deps.isApprovalActive() ||
        liveScreen.hasOverlay()
      ) {
        return;
      }
      if (deps.launch.isBusy()) {
        deps.addNotice(deps.t.switchModelBusy(), "warning");
        return;
      }

      const models = await refreshModels(gen);
      if (
        deps.isLeaving() ||
        gen !== deps.getGeneration() ||
        deps.isApprovalActive() ||
        liveScreen.hasOverlay() ||
        deps.launch.isBusy()
      ) {
        return;
      }

      const session = deps.getSession();
      const current = activeModelTarget(session, models);
      const ready = readyChatModels(models);
      if (ready.length === 0) {
        deps.addNotice(deps.copy.notices.noReadyModels, "warning");
        return;
      }

      const effective = scopedModels.effectiveModels(session.projectId, ready);
      const candidates = effective.models;
      if (candidates.length === 0) {
        deps.addNotice(deps.copy.notices.scopedModelsNoneReady, "warning");
        return;
      }

      const currentIdx = current
        ? candidates.findIndex(
            (m) => m.provider === current.provider && m.modelId === current.modelId,
          )
        : -1;
      if (candidates.length === 1 && currentIdx === 0) {
        const only = candidates[0]!;
        const label = formatModelLabel(only.provider, only.modelId);
        deps.addNotice(
          effective.scoped
            ? deps.copy.notices.onlyOneScopedModel(label)
            : deps.copy.notices.onlyOneReadyModel(label),
          "muted",
        );
        return;
      }

      const nextIdx =
        currentIdx < 0
          ? direction > 0
            ? 0
            : candidates.length - 1
          : (currentIdx + direction + candidates.length) % candidates.length;
      const next = candidates[nextIdx]!;
      await activateModelNow({ provider: next.provider, modelId: next.modelId }, gen);
    });
  };

  const emitThinkingOutcome = (outcome: ThinkingOutcome): void => {
    const [primary, ...extra] = formatThinkingOutcome(outcome, deps.t);
    if (primary === undefined) return;
    switch (outcome.kind) {
      case "invalid":
      case "error":
        deps.addNotice(primary, "error");
        break;
      case "current":
      case "pinned":
        deps.addNotice(primary, "info");
        break;
      case "held":
        flashNotice(primary, "success");
        break;
    }
    for (const note of extra) {
      deps.addNotice(note, "info");
    }
  };

  const resolveCurrentModelThinking = async (
    gen: number,
    allowProjectRefresh = true,
  ): Promise<ModelThinkingFacts | undefined> => {
    const session = deps.getSession();
    const cached = lookupActiveModelThinking(session, deps.getCachedModels());
    if (cached.known) return cached.thinking;
    if (session.session !== null && session.session.projectId !== session.projectId) {
      const facts = await session.modelThinking();
      if (gen !== deps.getGeneration() || deps.isLeaving()) return undefined;
      return facts;
    }
    if (!allowProjectRefresh) return cached.thinking;
    const fresh = await refreshModels(gen);
    if (gen !== deps.getGeneration() || deps.isLeaving()) return undefined;
    return lookupActiveModelThinking(deps.getSession(), fresh).thinking;
  };

  const applyThinkingNow = async (parsed: ThinkingCommandResult, gen: number): Promise<void> => {
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    const outcome = await deps.getSession().applyThinkingCommand(parsed);
    if (gen !== deps.getGeneration() || deps.isLeaving()) return;
    emitThinkingOutcome(outcome);
    deps.chrome.sync();
  };

  const applyThinking = (parsed: ThinkingCommandResult, gen: number): Promise<void> =>
    enqueueThinking(() => applyThinkingNow(parsed, gen));

  const openThinkingPicker: SettingsChildPicker = async (parentToken) => {
    const screen = deps.getScreen();
    if (!screen || !deps.guardOverlayAllowed()) return;
    const gen = deps.getGeneration();
    const token = parentToken ?? deps.nextOverlayToken();
    const thinking = await resolveCurrentModelThinking(gen, parentToken === undefined);
    const liveScreen = deps.getScreen();
    if (!liveScreen || !deps.isOverlayCurrent(gen, token)) return;
    const levels = resolveThinkingLevels(thinking);
    const current = effectiveThinkingLevel(
      thinking,
      activeThinkingDisplay(deps.getSession(), deps.getTranscript()),
    );
    const picked = await liveScreen.openPicker(
      buildThinkingPickerOptions(current, deps.copy, levels),
    );
    if (!deps.isOverlayCurrent(gen, token)) return;
    if (!picked) return "cancelled";
    await enqueueThinking(async () => {
      if (gen !== deps.getGeneration() || deps.isLeaving()) return;
      const latestCurrent = effectiveThinkingLevel(
        thinking,
        activeThinkingDisplay(deps.getSession(), deps.getTranscript()),
      );
      if (picked.value === latestCurrent) {
        const label = deps.getSession().thinkingLevelLabel();
        emitThinkingOutcome({
          kind: "current",
          label,
          ...resolveThinkingModelDetails(thinking, label, deps.t),
        });
        deps.chrome.sync();
        return;
      }
      await applyThinkingNow({ ok: true, level: picked.value }, gen);
    });
  };

  const cycleThinking = async (): Promise<void> => {
    const screen = deps.getScreen();
    if (!screen || deps.isLeaving() || deps.isApprovalActive() || screen.hasOverlay()) return;
    const gen = deps.getGeneration();
    await enqueueThinking(async () => {
      const liveScreen = deps.getScreen();
      if (
        !liveScreen ||
        deps.isLeaving() ||
        gen !== deps.getGeneration() ||
        deps.isApprovalActive() ||
        liveScreen.hasOverlay()
      ) {
        return;
      }
      const thinking = await resolveCurrentModelThinking(gen);
      const screenAfter = deps.getScreen();
      if (
        !screenAfter ||
        deps.isLeaving() ||
        gen !== deps.getGeneration() ||
        deps.isApprovalActive() ||
        screenAfter.hasOverlay()
      ) {
        return;
      }
      const levels = resolveThinkingLevels(thinking);
      const current = effectiveThinkingLevel(
        thinking,
        activeThinkingDisplay(deps.getSession(), deps.getTranscript()),
      );
      const next = nextThinkingLevel(current, levels);
      await applyThinkingNow({ ok: true, level: next }, gen);
    });
  };

  return {
    refreshModels,
    openModelPicker,
    handleModelCommand,
    handleScopedModelsCommand,
    runSetup,
    handleSwitchModelCommand,
    enqueueActivateModel,
    cycleModel,
    applyThinking,
    openThinkingPicker,
    cycleThinking,
  };
}
