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
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import { formatModelLabel } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import {
  activeApprovalMode,
  activeModelLabel,
  activeThinkingDisplay,
  bannerSetupState,
  resolveSessionModelReadiness,
} from "./chrome.js";
import type { TuiCopy } from "./copy.js";
import { buildSettingsPickerOptions, type SettingsMenuAction } from "./pickers.js";
import type { NoticeTone, PenguinTuiScreen, PickerItem } from "./screen/types.js";

/** Child picker opener invoked from `/settings`; returns `"cancelled"` when dismissed via Esc. */
export type SettingsChildPicker = (parentToken?: number) => Promise<"cancelled" | void>;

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
  readonly openModelPicker: SettingsChildPicker;
  readonly runSetup: (mode: "login" | "logout" | "default") => Promise<void>;
  readonly openThinkingPicker: SettingsChildPicker;
  readonly openResumePicker: SettingsChildPicker;
  readonly openPermissionsPicker?: SettingsChildPicker;
  readonly addNotice: (text: string, tone?: NoticeTone) => void;
}

type SettingsMenuItemAction = SettingsMenuAction | "permissions";

/** Opens the `/settings` picker and dispatches the selected management action. */
export async function openSettingsMenu(deps: SettingsMenuDeps): Promise<void> {
  const screen = deps.getScreen();
  if (!screen || !deps.guardOverlayAllowed()) return;

  const gen = deps.getGeneration();
  const token = deps.nextOverlayToken();
  const models = await deps.refreshModels(gen);
  if (!deps.isOverlayCurrent(gen, token)) return;

  let focusedId: string | undefined;

  while (deps.isOverlayCurrent(gen, token)) {
    const liveScreen = deps.getScreen();
    if (!liveScreen) return;

    const session = deps.getSession();
    const transcript = deps.getTranscript();
    const setupStatus = bannerSetupState(resolveSessionModelReadiness(session, models)) ?? "ready";
    const defaultModelLabel = models?.defaultModel
      ? formatModelLabel(models.defaultModel.provider, models.defaultModel.modelId)
      : undefined;
    const sessionLabel =
      session.session !== null ? shortSessionId(session.session.sessionId) : undefined;

    const baseOptions = buildSettingsPickerOptions(
      {
        modelLabel: activeModelLabel(session, models, deps.t),
        setupStatus,
        defaultModelLabel,
        thinkingLabel: activeThinkingDisplay(session, transcript) ?? session.thinkingLevelLabel(),
        toolsExpanded: liveScreen.getToolsExpanded(),
        thinkingVisible: liveScreen.getThinkingVisible(),
        sessionLabel,
      },
      deps.copy,
    );
    const items: PickerItem<SettingsMenuItemAction>[] = [...baseOptions.items];
    if (deps.openPermissionsPicker !== undefined) {
      items.push({
        id: "permissions",
        label: deps.copy.pickers.settingsPermissionsLabel,
        description: activeApprovalMode(session) ?? deps.copy.pickers.settingsPermissionsDefault,
        detail: deps.copy.pickers.settingsPermissionsDetail,
        value: "permissions",
        keywords: [
          "permissions",
          "approval",
          "approve",
          "policy",
          "read-only",
          "allow-all",
          "always-ask",
          "deny-all",
          "权限",
          "审批",
        ],
      });
    }

    const picked = await liveScreen.openPicker({
      ...baseOptions,
      items,
      ...(focusedId !== undefined ? { initialSelectedId: focusedId } : {}),
    });
    if (!picked || !deps.isOverlayCurrent(gen, token)) return;

    focusedId = picked.id;

    switch (picked.value) {
      case "model":
        if ((await deps.openModelPicker(token)) === "cancelled") continue;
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
        if ((await deps.openThinkingPicker(token)) === "cancelled") continue;
        return;
      case "toggle-tools": {
        const expanded = !liveScreen.getToolsExpanded();
        liveScreen.setToolsExpanded(expanded);
        deps.addNotice(expanded ? deps.t.verboseOn() : deps.t.verboseOff(), "muted");
        return;
      }
      case "toggle-thinking": {
        const visible = !liveScreen.getThinkingVisible();
        liveScreen.setThinkingVisible(visible);
        deps.addNotice(
          visible ? deps.copy.notices.reasoningShown : deps.copy.notices.reasoningHidden,
          "muted",
        );
        return;
      }
      case "sessions":
        if ((await deps.openResumePicker(token)) === "cancelled") continue;
        return;
      case "permissions":
        if ((await deps.openPermissionsPicker?.(token)) === "cancelled") continue;
        return;
    }
  }
}
