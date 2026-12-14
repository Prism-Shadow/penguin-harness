/**
 * Pi-like `/settings` quick menu controller for `runTui`: surfaces live model, credential setup,
 * Project default model, credential removal, thinking level, tool/reasoning visibility toggles,
 * and Session switching in one overlay without duplicating each flow's state guards.
 */
import {
  shortSessionId,
  type Messages,
  type ModelsResponse,
} from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "../interactive/session.js";
import { formatModelLabel } from "../switch-model-command.js";
import type { Transcript } from "../transcript/index.js";
import {
  activeModelLabel,
  activeThinkingDisplay,
  bannerSetupState,
  resolveSessionModelReadiness,
} from "./chrome.js";
import type { TuiCopy } from "./copy.js";
import { buildSettingsPickerOptions } from "./pickers.js";
import type { NoticeTone, PenguinTuiScreen } from "./screen/types.js";

export interface SettingsMenuDeps {
  readonly t: Messages;
  readonly copy: TuiCopy;
  readonly getScreen: () => PenguinTuiScreen | undefined;
  readonly getSession: () => InteractiveSession;
  readonly getTranscript: () => Transcript;
  readonly getGeneration: () => number;
  readonly guardOverlayAllowed: () => boolean;
  readonly nextOverlayToken: () => number;
  readonly isOverlayCurrent: (gen: number, token: number) => boolean;
  readonly refreshModels: (gen: number) => Promise<ModelsResponse | undefined>;
  readonly openModelPicker: () => Promise<void>;
  readonly runSetup: (mode: "login" | "logout" | "default") => Promise<void>;
  readonly openThinkingPicker: () => Promise<void>;
  readonly openResumePicker: () => Promise<void>;
  readonly addNotice: (text: string, tone?: NoticeTone) => void;
}

/** Opens the `/settings` picker and dispatches the selected management action. */
export async function openSettingsMenu(deps: SettingsMenuDeps): Promise<void> {
  const screen = deps.getScreen();
  if (!screen || !deps.guardOverlayAllowed()) return;

  const gen = deps.getGeneration();
  const token = deps.nextOverlayToken();
  const models = await deps.refreshModels(gen);
  if (!deps.isOverlayCurrent(gen, token)) return;

  const session = deps.getSession();
  const transcript = deps.getTranscript();
  const setupStatus = bannerSetupState(resolveSessionModelReadiness(session, models)) ?? "ready";
  const defaultModelLabel = models?.defaultModel
    ? formatModelLabel(models.defaultModel.provider, models.defaultModel.modelId)
    : undefined;
  const sessionLabel =
    session.session !== null ? shortSessionId(session.session.sessionId) : undefined;

  const picked = await screen.openPicker(
    buildSettingsPickerOptions(
      {
        modelLabel: activeModelLabel(session, models, deps.t),
        setupStatus,
        defaultModelLabel,
        thinkingLabel: activeThinkingDisplay(session, transcript) ?? session.thinkingLevelLabel(),
        toolsExpanded: screen.getToolsExpanded(),
        thinkingVisible: screen.getThinkingVisible(),
        sessionLabel,
      },
      deps.copy,
    ),
  );
  if (!picked || !deps.isOverlayCurrent(gen, token)) return;

  switch (picked.value) {
    case "model":
      await deps.openModelPicker();
      return;
    case "setup":
      await deps.runSetup("login");
      return;
    case "default":
      await deps.runSetup("default");
      return;
    case "logout":
      await deps.runSetup("logout");
      return;
    case "thinking":
      await deps.openThinkingPicker();
      return;
    case "toggle-tools": {
      const expanded = !screen.getToolsExpanded();
      screen.setToolsExpanded(expanded);
      deps.addNotice(expanded ? deps.t.verboseOn() : deps.t.verboseOff(), "muted");
      return;
    }
    case "toggle-thinking": {
      const visible = !screen.getThinkingVisible();
      screen.setThinkingVisible(visible);
      deps.addNotice(
        visible ? deps.copy.notices.reasoningShown : deps.copy.notices.reasoningHidden,
        "muted",
      );
      return;
    }
    case "sessions":
      await deps.openResumePicker();
      return;
  }
}
