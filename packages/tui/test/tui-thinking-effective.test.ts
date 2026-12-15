/**
 * Effective thinking-level resolution in TUI picker and Shift+Tab cycling (`model-actions.ts`).
 *
 * - Given model facts with levels [none, low, high, max] and `appliesAs.medium = high` while
 *   `medium` is pinned, when the thinking picker opens and Enter confirms the preselected item,
 *   it preselects `high`, keeps the original `medium` pin without re-applying, and shows the
 *   current-level and applied-as notices.
 * - Given the same mapped `medium` -> `high` pin, when the user selects a different level (`max`)
 *   in the thinking picker, the new level is applied.
 * - Given the same mapped `medium` -> `high` pin, when Shift+Tab cycles thinking, it advances
 *   from effective `high` to `max` instead of restarting from `none`.
 * - Given a mapped pin whose effective level is the last model level (`medium` -> `max`), when
 *   Shift+Tab cycles thinking, it wraps to `none`.
 * - Given no thinking level pinned (`undefined`), when the thinking picker opens and the user
 *   picks `high`, no option is preselected as current and `high` is applied.
 * - Given no thinking level pinned (`undefined`), when Shift+Tab cycles thinking, it starts at
 *   the first selectable level (`none`).
 * - Given a pin already listed in the model's levels (`low`), when the thinking picker opens and
 *   Enter confirms it, no re-apply runs and only the current-level notice is emitted (no
 *   applied-as note).
 * - Given a model without thinking facts and `medium` pinned, when Shift+Tab cycles thinking, it
 *   uses raw `medium` on the default ladder and advances to `high`.
 * - Given model facts mapping `medium` -> `high`, when an explicit `/thinking medium` command is
 *   applied, `medium` is forwarded unchanged to the session.
 */
import { describe, expect, it, vi } from "vitest";
import type { DefaultChatThinkingLevel } from "@prismshadow/penguin-core";
import { getMessages, type ModelsResponse } from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type { ThinkingOutcome } from "@prismshadow/penguin-cli-runtime/interactive/types";
import type {
  ModelThinkingFacts,
  ThinkingCommandResult,
} from "@prismshadow/penguin-cli-runtime/thinking-command";
import type { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import type { ScreenSyncController } from "../src/chrome.js";
import { getTuiCopy } from "../src/copy.js";
import type { LaunchController } from "../src/launch.js";
import { createModelActionsController, type ModelActionsDeps } from "../src/model-actions.js";
import type {
  NoticeTone,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
} from "../src/screen/types.js";

const MAPPED_FACTS: ModelThinkingFacts = {
  levels: ["none", "low", "high", "max"],
  appliesAs: { medium: "high" },
};

interface HarnessOptions {
  readonly pinned?: DefaultChatThinkingLevel;
  readonly thinking?: ModelThinkingFacts;
  readonly pick?: DefaultChatThinkingLevel | "preselected" | null;
}

function createThinkingHarness(opts: HarnessOptions = {}) {
  let pinned = opts.pinned;
  const notices: Array<{ readonly text: string; readonly tone: NoticeTone | undefined }> = [];
  const openedPickers: PickerOptions<DefaultChatThinkingLevel>[] = [];
  const appliedCommands: ThinkingCommandResult[] = [];
  const syncCalls = vi.fn();

  let cachedModels: ModelsResponse | undefined = {
    defaultModel: { provider: "openai", modelId: "gpt-test" },
    models: [
      {
        provider: "openai",
        modelId: "gpt-test",
        ...(opts.thinking !== undefined ? { thinking: opts.thinking } : {}),
      },
    ],
  } as unknown as ModelsResponse;

  const sessionState = {
    projectId: "proj-1",
    provider: "openai",
    modelId: "gpt-test",
    get thinkingLevel(): DefaultChatThinkingLevel | undefined {
      return pinned;
    },
  };

  const applyThinkingCommand = vi.fn((parsed: ThinkingCommandResult): Promise<ThinkingOutcome> => {
    appliedCommands.push(parsed);
    if (parsed.ok && parsed.level !== null) {
      pinned = parsed.level;
      return Promise.resolve({ kind: "pinned", level: parsed.level });
    }
    return Promise.resolve({ kind: "current", label: pinned ?? "default" });
  });

  const session = {
    projectId: "proj-1",
    session: sessionState,
    pending: null,
    models: cachedModels,
    thinkingLevelLabel: (): string => pinned ?? "default",
    applyThinkingCommand,
  } as unknown as InteractiveSession;

  const transcript = {
    session: {},
  } as unknown as Transcript;

  const openPicker = vi.fn(
    <T = string>(options: PickerOptions<T>): Promise<PickerItem<T> | null> => {
      openedPickers.push(options as unknown as PickerOptions<DefaultChatThinkingLevel>);
      const pick = opts.pick ?? "preselected";
      if (pick === null) return Promise.resolve(null);
      if (pick === "preselected") {
        const selected =
          options.items.find((item) => item.id === options.initialSelectedId) ??
          options.items[0] ??
          null;
        return Promise.resolve(selected);
      }
      return Promise.resolve(options.items.find((item) => item.id === pick) ?? null);
    },
  );

  const screen = {
    openPicker,
    hasOverlay: () => false,
  } as unknown as PenguinTuiScreen;

  const chrome = {
    sync: syncCalls,
    refreshCommands: vi.fn(),
  } as unknown as ScreenSyncController;

  const launch = {
    isBusy: () => false,
    enqueue: <T>(task: () => Promise<T>): Promise<T> => task(),
  } as unknown as LaunchController;

  let overlayToken = 0;
  const deps: ModelActionsDeps = {
    locale: "en",
    t: getMessages("en"),
    copy: getTuiCopy("en"),
    launch,
    chrome,
    getScreen: () => screen,
    getSession: () => session,
    getTranscript: () => transcript,
    getCachedModels: () => cachedModels,
    setCachedModels: (models) => {
      cachedModels = models;
    },
    getGeneration: () => 1,
    isLeaving: () => false,
    isApprovalActive: () => false,
    guardOverlayAllowed: () => true,
    nextOverlayToken: () => {
      overlayToken += 1;
      return overlayToken;
    },
    isOverlayCurrent: (gen, token) => gen === 1 && token === overlayToken,
    addNotice: (text, tone) => {
      notices.push({ text, tone });
    },
    addErrorNotice: vi.fn(),
  };

  const controller = createModelActionsController(deps);

  return {
    controller,
    notices,
    openedPickers,
    appliedCommands,
    applyThinkingCommand,
    syncCalls,
    getPinned: () => pinned,
  };
}

describe("TUI effective thinking level", () => {
  it("preselects effective high in picker for mapped medium pin, keeps original pin on Enter, and shows current notes", async () => {
    const h = createThinkingHarness({
      pinned: "medium",
      thinking: MAPPED_FACTS,
      pick: "preselected",
    });

    await h.controller.openThinkingPicker();

    expect(h.openedPickers).toHaveLength(1);
    const picker = h.openedPickers[0]!;
    expect(picker.initialSelectedId).toBe("high");
    expect(picker.items.map((item) => item.id)).toEqual(["none", "low", "high", "max"]);
    expect(picker.items.filter((item) => item.current).map((item) => item.id)).toEqual(["high"]);

    expect(h.applyThinkingCommand).not.toHaveBeenCalled();
    expect(h.getPinned()).toBe("medium");
    expect(h.syncCalls).toHaveBeenCalledTimes(1);
    expect(h.notices).toHaveLength(2);
    expect(h.notices[0]?.tone).toBe("info");
    expect(h.notices[0]?.text).toContain("medium");
    expect(h.notices[1]?.tone).toBe("info");
    expect(h.notices[1]?.text).toContain("high");
  });

  it("applies a different level selected from the picker when medium maps to high", async () => {
    const h = createThinkingHarness({
      pinned: "medium",
      thinking: MAPPED_FACTS,
      pick: "max",
    });

    await h.controller.openThinkingPicker();

    expect(h.openedPickers[0]?.initialSelectedId).toBe("high");
    expect(h.appliedCommands).toEqual([{ ok: true, level: "max" }]);
    expect(h.getPinned()).toBe("max");
  });

  it("cycles Shift+Tab from effective high to max when medium maps to high", async () => {
    const h = createThinkingHarness({
      pinned: "medium",
      thinking: MAPPED_FACTS,
    });

    await h.controller.cycleThinking();

    expect(h.appliedCommands).toEqual([{ ok: true, level: "max" }]);
    expect(h.getPinned()).toBe("max");
  });

  it("wraps Shift+Tab to none when mapped effective level is at the end of the ladder", async () => {
    const h = createThinkingHarness({
      pinned: "medium",
      thinking: {
        levels: ["none", "low", "high", "max"],
        appliesAs: { medium: "max" },
      },
    });

    await h.controller.cycleThinking();

    expect(h.appliedCommands).toEqual([{ ok: true, level: "none" }]);
    expect(h.getPinned()).toBe("none");
  });

  it("leaves picker without a current preselection and applies the chosen level when no level is pinned", async () => {
    const h = createThinkingHarness({
      thinking: MAPPED_FACTS,
      pick: "high",
    });

    await h.controller.openThinkingPicker();

    const picker = h.openedPickers[0]!;
    expect(picker.initialSelectedId).toBeUndefined();
    expect(picker.items.some((item) => item.current)).toBe(false);
    expect(h.appliedCommands).toEqual([{ ok: true, level: "high" }]);
    expect(h.getPinned()).toBe("high");
  });

  it("starts Shift+Tab at the first selectable level when no level is pinned", async () => {
    const h = createThinkingHarness({
      thinking: MAPPED_FACTS,
    });

    await h.controller.cycleThinking();

    expect(h.appliedCommands).toEqual([{ ok: true, level: "none" }]);
    expect(h.getPinned()).toBe("none");
  });

  it("keeps a directly listed pin on picker Enter with only the current-level notice", async () => {
    const h = createThinkingHarness({
      pinned: "low",
      thinking: MAPPED_FACTS,
      pick: "preselected",
    });

    await h.controller.openThinkingPicker();

    expect(h.openedPickers[0]?.initialSelectedId).toBe("low");
    expect(h.applyThinkingCommand).not.toHaveBeenCalled();
    expect(h.notices).toHaveLength(1);
    expect(h.notices[0]?.tone).toBe("info");
    expect(h.notices[0]?.text).toContain("low");
  });

  it("cycles raw medium on the default ladder when the model reports no thinking facts", async () => {
    const h = createThinkingHarness({
      pinned: "medium",
    });

    await h.controller.cycleThinking();

    expect(h.appliedCommands).toEqual([{ ok: true, level: "high" }]);
    expect(h.getPinned()).toBe("high");
  });

  it("forwards explicit /thinking medium unchanged even when the model maps medium to high", async () => {
    const h = createThinkingHarness({
      pinned: "low",
      thinking: MAPPED_FACTS,
    });

    await h.controller.applyThinking({ ok: true, level: "medium" }, 1);

    expect(h.appliedCommands).toEqual([{ ok: true, level: "medium" }]);
    expect(h.getPinned()).toBe("medium");
  });
});
