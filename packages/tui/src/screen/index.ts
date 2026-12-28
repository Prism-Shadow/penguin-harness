import {
  ProcessTerminal,
  getKeybindings,
  isKeyRelease,
  matchesKey,
  type Component,
  type OverlayHandle,
  type OverlayOptions,
  type Terminal,
} from "@earendil-works/pi-tui";
import { ENTER_AFTER_APPROVAL_MS } from "@prismshadow/penguin-cli-runtime/interactive/approval";
import { ApprovalPanel, DEFAULT_APPROVAL_GUARD_MS, isMessageText } from "./approval.js";
import { PenguinAutocompleteProvider } from "./autocomplete.js";
import { ActivityBar, PenguinEditor, QueueBar } from "./composer.js";
import { getScreenCopy, type ScreenCopy } from "./copy.js";
import { FooterBar, type FooterContext, type FooterHintMode } from "./footer.js";
import {
  isCtrlC,
  isCtrlD,
  isCtrlG,
  isCtrlL,
  isCtrlO,
  isCtrlP,
  isCtrlT,
  isEscape,
  isHelpKey,
  isShiftCtrlP,
  isShiftTab,
} from "./keys.js";
import { FullscreenLayout } from "./layout.js";
import { createTerminalLifecycleGuard, type LifecycleRestoreReason } from "./lifecycle.js";
import { HelpOverlay, PickerOverlay } from "./overlays.js";
import { isUnbracketedMultilineChunk } from "./paste-guard.js";
import { PromptInputPanel } from "./prompt-input.js";
import { sanitizeSingleLine } from "./sanitize.js";
import { createScreenTheme, detectColorSupport, type ScreenTheme } from "./theme.js";
import { TranscriptView } from "./transcript.js";
import type {
  ApprovalRequest,
  ApprovalResult,
  FooterFlash,
  FooterFlashOptions,
  FooterState,
  HelpShortcut,
  ModelChoice,
  OpenModelPickerOptions,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  PromptInputOptions,
  QueuedMessage,
  ScreenActivity,
  ScreenIntent,
  ScreenLocale,
  ScreenSlashCommand,
  ScreenState,
  SessionBanner,
  TranscriptItem,
  TuiScreenOptions,
} from "./types.js";

const DEFAULT_EXIT_CONFIRM_MS = 2000;
const DEFAULT_FOOTER_FLASH_MS = 3000;
const LIVE_TOOL_POLL_INTERVAL_MS = 200;
const DEFAULT_TOOL_HEAD = 4;
const DEFAULT_TOOL_TAIL = 4;
const DEFAULT_MAX_EXPANDED_TOOL_LINES = 400;
const DEFAULT_MAX_STORED_TOOL_LINES = 2000;
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
const ALT_SCREEN_RESTORE_PREFIX =
  "\x1b[?2026l\x1b[?1006l\x1b[?1004l\x1b[?1003l\x1b[?1002l\x1b[?1000l\x1b[?7h\x1b[?25h";
const ALT_SCREEN_RESTORE_SUFFIX = "\x1b[?1049l\x1b[?25h";
const SGR_MOUSE_RE = /^\x1b\[<\d+;\d+;\d+[Mm]$/;
const SGR_WHEEL_RE = /^\x1b\[<(\d+);\d+;\d+[Mm]$/;

function isMouseOrFocusSequence(data: string): boolean {
  return (
    data === "\x1b[I" ||
    data === "\x1b[O" ||
    SGR_MOUSE_RE.test(data) ||
    (data.length === 6 && data.startsWith("\x1b[M"))
  );
}

function isWheelSequence(data: string): boolean {
  const sgr = SGR_WHEEL_RE.exec(data);
  if (sgr) {
    const button = Number.parseInt(sgr[1]!, 10);
    return (button & 64) !== 0 && ((button & 3) === 0 || (button & 3) === 1);
  }
  if (data.length === 6 && data.startsWith("\x1b[M")) {
    const button = data.charCodeAt(3) - 32;
    return (button & 64) !== 0 && ((button & 3) === 0 || (button & 3) === 1);
  }
  return false;
}

interface ActiveOverlay {
  readonly kind: "picker" | "help";
  readonly handle: OverlayHandle;
  readonly cancel: () => void;
}

type InlineLayoutMode = "normal" | "approval" | "prompt";

const BOTTOM_PANEL_OVERLAY_OPTIONS: OverlayOptions = {
  anchor: "bottom-center",
  width: "100%",
  maxHeight: "80%",
  margin: { top: 0, right: 0, bottom: 1, left: 0 },
};

/**
 * Create a fullscreen alternate-screen Penguin terminal UI backed by `@earendil-works/pi-tui`.
 *
 * Owns terminal/TUI lifecycle, multi-line editor, slash and `@` completion, overlays
 * (model picker, generic pickers, help), inline approval selection with draft preservation,
 * bilingual copy, diff-aware rendering, bounded collapsible tool output, and cached
 * incremental transcript layout. Emits typed `ScreenIntent` events for the session layer.
 */
export function createTuiScreen(options: TuiScreenOptions = {}): PenguinTuiScreen {
  const ownsProcessTerminal = options.terminal === undefined;
  const terminal: Terminal = options.terminal ?? new ProcessTerminal();
  const isTTY = ownsProcessTerminal ? Boolean(process.stdout.isTTY) : true;
  const colorEnabled = options.color ?? detectColorSupport(isTTY, options.env);
  const theme: ScreenTheme = createScreenTheme(colorEnabled);
  const showHardwareCursor = options.showHardwareCursor ?? true;
  const exitConfirmMs = options.exitConfirmMs ?? DEFAULT_EXIT_CONFIRM_MS;
  const footerFlashMs =
    options.footerFlashMs !== undefined &&
    Number.isFinite(options.footerFlashMs) &&
    options.footerFlashMs > 0
      ? options.footerFlashMs
      : DEFAULT_FOOTER_FLASH_MS;
  const autoOpenModelPicker = options.autoOpenModelPicker ?? true;
  const customShortcuts: readonly HelpShortcut[] = options.customShortcuts ?? [];
  const enableProcessHooks = options.processHooks ?? ownsProcessTerminal;

  let locale: ScreenLocale = options.locale ?? "en";
  let copy: ScreenCopy = getScreenCopy(locale);

  let tuiOnInput: ((data: string) => void) | null = null;
  let handleGuardedInput: ((data: string, forward: (data: string) => void) => void) | null = null;
  const guardedTerminal: Terminal = new Proxy(terminal, {
    get(target, prop) {
      if (prop === "start") {
        return (onInput: (data: string) => void, onResize: () => void): void => {
          tuiOnInput = onInput;
          target.start((data) => {
            if (handleGuardedInput) {
              handleGuardedInput(data, onInput);
              return;
            }
            onInput(data);
          }, onResize);
        };
      }
      if (prop === "stop") {
        return (): void => {
          tuiOnInput = null;
          target.stop();
        };
      }
      const desc = Reflect.getOwnPropertyDescriptor(target, prop);
      if (desc && !desc.configurable && !desc.writable) {
        return desc.value;
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  const tui = new FullscreenLayout(guardedTerminal, showHardwareCursor);
  let activeSessionId: string | undefined = options.initialState?.banner?.sessionId;
  let toolsExpanded = options.initialState?.toolsExpanded ?? false;
  let thinkingVisible = options.initialState?.thinkingVisible ?? true;
  let activity: ScreenActivity = options.initialState?.activity ?? { status: "idle" };
  let footerState: FooterState | null = options.initialState?.footer ?? null;
  let queued: readonly QueuedMessage[] = options.initialState?.queued ?? [];
  let models: readonly ModelChoice[] = options.initialState?.models ?? [];
  let workspaceRemote = options.remote ?? options.initialState?.footer?.remote ?? false;
  let workspacePath = options.workspacePath ?? options.initialState?.footer?.workspace;

  let running = false;
  let suspended = false;
  let disposed = false;
  let exitConfirmArmed = false;
  let exitConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  let footerFlash: FooterFlash | null = null;
  let footerFlashTimer: ReturnType<typeof setTimeout> | null = null;
  let liveToolPollTimer: ReturnType<typeof setInterval> | null = null;
  let activityBarRunning = false;
  const toolItemIds = new Set<string>();
  let activeOverlay: ActiveOverlay | null = null;
  let pendingApprovalResolver: ((result: ApprovalResult) => void) | null = null;
  let keepAnsweredApproval: (() => boolean) | null = null;
  const approvalGuardMs = options.approvalGuardMs ?? DEFAULT_APPROVAL_GUARD_MS;
  const enterAfterApprovalMs = approvalGuardMs === 0 ? 0 : ENTER_AFTER_APPROVAL_MS;
  /** Until then Enter doesn't send the draft: it was meant for the approval that has just closed. */
  let composerEnterFrom = 0;
  let pendingPromptResolver: ((value: string | null) => void) | null = null;
  let layoutMode: InlineLayoutMode | null = null;
  let inBracketedPaste = false;
  let bracketedPasteTail = "";

  const intentListeners = new Set<(intent: ScreenIntent) => void>();
  if (options.onIntent) intentListeners.add(options.onIntent);

  const emitIntent = (intent: ScreenIntent): void => {
    for (const listener of [...intentListeners]) {
      listener(intent);
    }
  };

  const requestRender = (force = false): void => {
    if (!running || suspended || disposed) return;
    tui.requestRender(force);
  };

  const transcript = new TranscriptView(
    options.initialState?.banner ?? null,
    {
      theme,
      copy,
      toolsExpanded,
      thinkingVisible,
      toolCollapseHead: options.toolCollapseHead ?? DEFAULT_TOOL_HEAD,
      toolCollapseTail: options.toolCollapseTail ?? DEFAULT_TOOL_TAIL,
      maxExpandedToolLines: options.maxExpandedToolLines ?? DEFAULT_MAX_EXPANDED_TOOL_LINES,
      maxStoredToolLines: options.maxStoredToolLines ?? DEFAULT_MAX_STORED_TOOL_LINES,
    },
    {
      requestRender: () => requestRender(),
      onLiveToolsEmpty: () => syncLiveToolPolling(),
    },
  );

  const spinnerIntervalMs = options.spinnerIntervalMs ?? (ownsProcessTerminal ? 100 : 0);
  const activityBar = new ActivityBar(theme, copy, () => requestRender(), spinnerIntervalMs);
  const queueBar = new QueueBar(theme, copy);

  const isSpinnerTicking = (): boolean =>
    activityBarRunning && activity.status !== "idle" && spinnerIntervalMs > 0;

  const stopLiveToolPolling = (): void => {
    if (liveToolPollTimer !== null) {
      clearInterval(liveToolPollTimer);
      liveToolPollTimer = null;
    }
  };

  const shouldPollLiveTools = (): boolean =>
    running && !suspended && !disposed && !isSpinnerTicking() && transcript.hasLiveTools();

  const syncLiveToolPolling = (): void => {
    if (shouldPollLiveTools()) {
      if (liveToolPollTimer === null) {
        liveToolPollTimer = setInterval(() => {
          if (!shouldPollLiveTools()) {
            stopLiveToolPolling();
            return;
          }
          requestRender();
        }, LIVE_TOOL_POLL_INTERVAL_MS);
        liveToolPollTimer.unref?.();
      }
    } else {
      stopLiveToolPolling();
    }
  };

  const setActivityBarRunning = (active: boolean): void => {
    activityBarRunning = active;
    activityBar.setScreenRunning(active);
    syncLiveToolPolling();
  };

  const resolveActiveApproval = (result: ApprovalResult, emit: boolean): void => {
    const resolver = pendingApprovalResolver;
    pendingApprovalResolver = null;
    if (emit && keepAnsweredApproval?.() === true) {
      approvalPanel.markAnswered();
    } else {
      approvalPanel.setRequest(null);
      composerEnterFrom = performance.now() + enterAfterApprovalMs;
      syncLayout();
      syncFooter();
      syncFocus();
      requestRender();
    }
    if (emit) {
      emitIntent({
        type: "approval",
        id: result.id,
        decision: result.decision,
        optionId: result.optionId,
      });
    }
    resolver?.(result);
  };

  const isApprovalInteractive = (): boolean =>
    running &&
    !suspended &&
    !disposed &&
    activeOverlay === null &&
    !tui.hasOverlay() &&
    !promptPanel.isActive() &&
    layoutMode === "approval" &&
    tui.getFocusedComponent() === approvalPanel;

  const approvalPanel = new ApprovalPanel(
    theme,
    copy,
    (result) => {
      if (!isApprovalInteractive()) return;
      resolveActiveApproval(result, true);
    },
    () => ({ columns: terminal.columns, rows: terminal.rows }),
    approvalGuardMs,
  );

  const clearPendingPrompt = (): void => {
    const resolver = pendingPromptResolver;
    pendingPromptResolver = null;
    promptPanel.clear();
    resolver?.(null);
  };

  const resolveActivePrompt = (value: string | null, shouldRender = true): void => {
    const resolver = pendingPromptResolver;
    pendingPromptResolver = null;
    const wasActive = promptPanel.isActive();
    promptPanel.clear();
    if (wasActive || resolver !== null) {
      syncLayout();
      syncFooter();
      syncFocus();
      if (shouldRender) {
        requestRender();
      }
    }
    resolver?.(value);
  };

  const promptPanel = new PromptInputPanel(theme, locale, {
    onSubmit: (value) => {
      if (!running || suspended || disposed) {
        resolveActivePrompt(null, false);
        return;
      }
      resolveActivePrompt(value);
    },
    onCancel: () => {
      resolveActivePrompt(null, running && !suspended && !disposed);
    },
  });

  const autocomplete = new PenguinAutocompleteProvider({
    commands: options.initialState?.commands ?? [],
    workspacePath,
    remote: workspaceRemote,
    workspacePathProvider: options.workspacePathProvider,
  });

  const editor = new PenguinEditor(
    tui,
    theme,
    {
      onFollowup: (text) => {
        if (!running || suspended || disposed) return;
        disarmExitConfirm();
        emitIntent({ type: "followup", text });
      },
      onRecall: (currentDraft) => {
        if (!running || suspended || disposed) return true;
        disarmExitConfirm();
        if (queued.length > 0) {
          emitIntent({ type: "recall", source: "queue", currentDraft });
          return true;
        }
        const recalled = editor.recallPreviousPrompt();
        emitIntent({ type: "recall", source: "history", currentDraft });
        if (recalled) requestRender();
        return true;
      },
      onLeave: () => {
        if (!running || suspended || disposed) return;
        cancelEditorPendingInput();
        disarmExitConfirm();
        emitIntent({ type: "leave", reason: "ctrl-d" });
      },
    },
    {
      paddingX: 1,
      autocompleteMaxVisible: 5,
      locale,
      ...(options.env !== undefined ? { env: options.env } : {}),
    },
  );
  editor.setAutocompleteProvider(autocomplete);
  if (options.initialState?.editorPlaceholder) {
    editor.setPlaceholder(options.initialState.editorPlaceholder);
  }
  editor.onSubmit = (rawText) => {
    if (
      !running ||
      suspended ||
      disposed ||
      activeOverlay !== null ||
      tui.hasOverlay() ||
      approvalPanel.isActive() ||
      promptPanel.isActive()
    ) {
      return;
    }
    disarmExitConfirm();
    const text = rawText.trim();
    if (text.length === 0) return;
    editor.addToHistory(text);
    emitIntent({ type: "submit", text });
  };

  const footerBar = new FooterBar(footerState, theme, copy, () => terminal.rows, true);
  const agentGroup: Component = {
    render: (width) => footerBar.renderAgents(width),
    invalidate: () => {
      footerBar.invalidate();
    },
  };

  function hasAltScreenSearch(): boolean {
    return activeOverlay === null && tui.hasOverlay();
  }

  // Fullscreen layout order (top to bottom):
  // - Normal mode: transcript scroll view -> activity -> queued messages -> running agents -> editor -> footer
  // - Approval mode: transcript scroll view -> focused inline approval (replaces bottom chrome
  //   while preserving editor draft/cursor state in memory for restoration on close)
  // - Prompt mode: transcript scroll view -> focused inline single-line prompt (replaces bottom
  //   chrome while preserving editor draft/cursor state in memory and isolating all input)
  function syncLayout(): void {
    const nextMode: InlineLayoutMode = promptPanel.isActive()
      ? "prompt"
      : approvalPanel.isActive() && !hasAltScreenSearch()
        ? "approval"
        : "normal";
    if (nextMode !== layoutMode || tui.children.length === 0) {
      layoutMode = nextMode;
      tui.clear();
      tui.addChild(transcript);
      if (nextMode === "approval") {
        tui.addChild(approvalPanel);
      } else if (nextMode === "prompt") {
        tui.addChild(promptPanel);
      } else {
        tui.addChild(activityBar);
        tui.addChild(queueBar);
        tui.addChild(agentGroup);
        tui.addChild(editor);
        tui.addChild(footerBar);
      }
    }
    setActivityBarRunning(running && !suspended && !disposed && nextMode === "normal");
  }

  function syncToolItems(items: readonly TranscriptItem[]): void {
    toolItemIds.clear();
    for (const item of items) {
      if (item.kind === "tool") toolItemIds.add(item.id);
    }
  }

  function computeHintMode(): FooterHintMode {
    if (exitConfirmArmed) return "exit-confirm";
    if (activeOverlay !== null || tui.hasOverlay()) return "overlay";
    if (approvalPanel.isActive()) return "approval";
    if (activity.status !== "idle") return "busy";
    return "idle";
  }

  function computeFooterContext(): FooterContext {
    return {
      interruptible: activity.interruptible !== false,
      hasToolOutput: toolItemIds.size > 0,
      toolsExpanded,
    };
  }

  function syncFooter(): void {
    footerBar.update(footerState, computeHintMode(), copy, computeFooterContext(), footerFlash);
  }

  function clearFooterFlashInternal(shouldRender: boolean): void {
    if (footerFlash === null && footerFlashTimer === null) return;
    footerFlash = null;
    if (footerFlashTimer !== null) {
      clearTimeout(footerFlashTimer);
      footerFlashTimer = null;
    }
    syncFooter();
    if (shouldRender) requestRender();
  }

  function flashFooterInternal(text: string, flashOpts: FooterFlashOptions = {}): void {
    if (disposed || suspended) return;
    const clean = sanitizeSingleLine(text).trim();
    if (clean.length === 0) return;
    const rawDuration = flashOpts.durationMs;
    const durationMs =
      rawDuration !== undefined && Number.isFinite(rawDuration) && rawDuration > 0
        ? rawDuration
        : footerFlashMs;
    footerFlash = {
      text: clean,
      ...(flashOpts.tone !== undefined ? { tone: flashOpts.tone } : {}),
    };
    if (footerFlashTimer !== null) {
      clearTimeout(footerFlashTimer);
    }
    footerFlashTimer = setTimeout(() => {
      footerFlashTimer = null;
      if (footerFlash !== null) {
        footerFlash = null;
        syncFooter();
        requestRender();
      }
    }, durationMs);
    footerFlashTimer.unref?.();
    syncFooter();
    requestRender();
  }

  function cancelEditorPendingInput(): void {
    editor.cancelHistorySearch();
    editor.dispose();
    inBracketedPaste = false;
    bracketedPasteTail = "";
  }

  function trackBracketedPasteChunk(data: string): boolean {
    if (!inBracketedPaste && !data.includes(PASTE_START)) {
      return false;
    }
    let remaining = data;
    while (remaining.length > 0) {
      if (!inBracketedPaste) {
        const startIdx = remaining.indexOf(PASTE_START);
        if (startIdx === -1) break;
        inBracketedPaste = true;
        bracketedPasteTail = "";
        remaining = remaining.slice(startIdx + PASTE_START.length);
      } else {
        const combined = bracketedPasteTail + remaining;
        const endIdx = combined.indexOf(PASTE_END);
        if (endIdx === -1) {
          bracketedPasteTail = combined.slice(-(PASTE_END.length - 1));
          break;
        }
        inBracketedPaste = false;
        bracketedPasteTail = "";
        remaining = combined.slice(endIdx + PASTE_END.length);
      }
    }
    return true;
  }

  function syncFocus(): void {
    if (activeOverlay !== null) {
      cancelEditorPendingInput();
      activeOverlay.handle.focus();
      return;
    }
    if (tui.hasOverlay()) {
      cancelEditorPendingInput();
      return;
    }
    if (promptPanel.isActive()) {
      cancelEditorPendingInput();
      tui.setFocus(promptPanel);
      return;
    }
    if (approvalPanel.isActive()) {
      cancelEditorPendingInput();
      // Coming from an overlay, a prompt or the editor: keys meant for that can still arrive.
      if (tui.getFocusedComponent() !== approvalPanel) approvalPanel.startGuard();
      tui.setFocus(approvalPanel);
      return;
    }
    tui.setFocus(editor);
  }

  function disarmExitConfirm(): void {
    if (!exitConfirmArmed && exitConfirmTimer === null) return;
    exitConfirmArmed = false;
    if (exitConfirmTimer !== null) {
      clearTimeout(exitConfirmTimer);
      exitConfirmTimer = null;
    }
    syncFooter();
    requestRender();
  }

  function armExitConfirm(): void {
    exitConfirmArmed = true;
    if (exitConfirmTimer !== null) clearTimeout(exitConfirmTimer);
    exitConfirmTimer = setTimeout(() => {
      exitConfirmTimer = null;
      if (exitConfirmArmed) {
        exitConfirmArmed = false;
        syncFooter();
        requestRender();
      }
    }, exitConfirmMs);
    exitConfirmTimer.unref?.();
    syncFooter();
    requestRender();
  }

  function toggleTools(): void {
    toolsExpanded = !toolsExpanded;
    transcript.updateRenderOptions({ toolsExpanded });
    syncFooter();
    emitIntent({ type: "toggle-tools", expanded: toolsExpanded });
    requestRender();
  }

  function toggleThinking(): void {
    thinkingVisible = !thinkingVisible;
    transcript.updateRenderOptions({ thinkingVisible });
    emitIntent({ type: "toggle-thinking", visible: thinkingVisible });
    requestRender();
  }

  function closeAltScreenSearch(): void {
    if (activeOverlay !== null || !tui.hasOverlay() || tuiOnInput === null) return;
    const kb = getKeybindings();
    if (kb.matches("\x1b[102;6u", "tui.altScreen.search")) {
      tuiOnInput("\x1b[102;6u");
    }
    const focused = tui.getFocusedComponent();
    const isSearchOverlayFocused =
      focused !== null &&
      focused !== editor &&
      focused !== approvalPanel &&
      focused !== promptPanel;
    if (
      tui.hasOverlay() &&
      isSearchOverlayFocused &&
      kb.matches("\x1b", "tui.altScreen.searchClose")
    ) {
      tuiOnInput("\x1b");
    }
    if (!tui.hasOverlay()) {
      syncLayout();
      syncFooter();
      syncFocus();
    }
  }

  function copyActiveSelection(): void {
    if (!tui.hasActiveSelection()) return;
    disarmExitConfirm();
    void tui.copyActiveSelectionToClipboard().catch(() => {
      // Best-effort clipboard copy; TuiAltScreen flashes errors when applicable.
    });
    tui.resetTextSelection();
    requestRender();
  }

  function applyBannerChange(banner: SessionBanner | null): boolean {
    const nextSessionId = banner?.sessionId;
    const sessionSwitched = activeSessionId !== undefined && nextSessionId !== activeSessionId;
    activeSessionId = nextSessionId;
    transcript.setBanner(banner);
    return sessionSwitched;
  }

  function resetHistoryViewForNewConversation(): void {
    closeAltScreenSearch();
    tui.resetHistoryView();
  }

  function closeOverlayInternal(): void {
    if (activeOverlay === null) return;
    const current = activeOverlay;
    activeOverlay = null;
    current.cancel();
    current.handle.hide();
    syncLayout();
    syncFooter();
    syncFocus();
    requestRender();
  }

  function promptInputInternal(promptOpts: PromptInputOptions): Promise<string | null> {
    if (disposed || suspended || approvalPanel.isActive()) {
      return Promise.resolve(null);
    }
    closeOverlayInternal();
    closeAltScreenSearch();
    tui.resetTextSelection();
    clearPendingPrompt();
    disarmExitConfirm();
    cancelEditorPendingInput();
    editor.dismissAutocomplete();
    promptPanel.open(promptOpts);
    syncLayout();
    syncFooter();
    syncFocus();
    requestRender();

    return new Promise<string | null>((resolve) => {
      pendingPromptResolver = resolve;
    });
  }

  function openPickerInternal<T = string>(
    pickerOptions: PickerOptions<T>,
  ): Promise<PickerItem<T> | null> {
    if (disposed || suspended) return Promise.resolve(null);
    if (promptPanel.isActive() || pendingPromptResolver !== null) {
      resolveActivePrompt(null, false);
    }
    closeOverlayInternal();
    closeAltScreenSearch();
    disarmExitConfirm();
    cancelEditorPendingInput();

    return new Promise<PickerItem<T> | null>((resolve) => {
      let settled = false;
      const settle = (value: PickerItem<T> | null): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      let handle: OverlayHandle | null = null;
      const overlay = new PickerOverlay<T>(
        pickerOptions,
        theme,
        copy,
        {
          onSelect: (item) => {
            if (activeOverlay?.handle === handle) activeOverlay = null;
            handle?.hide();
            syncLayout();
            syncFooter();
            syncFocus();
            requestRender();
            settle(item);
          },
          onCancel: () => {
            if (activeOverlay?.handle === handle) activeOverlay = null;
            handle?.hide();
            syncLayout();
            syncFooter();
            syncFocus();
            requestRender();
            settle(null);
          },
        },
        () => terminal.rows,
        () => terminal.columns,
      );

      handle = tui.showOverlay(overlay, BOTTOM_PANEL_OVERLAY_OPTIONS);
      activeOverlay = {
        kind: "picker",
        handle,
        cancel: () => settle(null),
      };
      syncFooter();
      requestRender();
    });
  }

  function openModelPickerInternal(
    pickerOpts: OpenModelPickerOptions = {},
  ): Promise<ModelChoice | null> {
    const source = pickerOpts.items ?? models;
    const pickerItems: PickerItem<ModelChoice>[] = source.map((choice) => {
      const id = `${choice.provider}/${choice.modelId}`;
      const isCurrent =
        choice.current === true ||
        (pickerOpts.currentProvider !== undefined &&
          pickerOpts.currentModelId !== undefined &&
          choice.provider === pickerOpts.currentProvider &&
          choice.modelId === pickerOpts.currentModelId);
      const unavailable = choice.available === false;
      return {
        id,
        label: choice.label ?? choice.modelId,
        value: choice,
        description: choice.provider,
        ...(choice.description || choice.reason
          ? { detail: choice.reason ?? choice.description }
          : {}),
        ...(unavailable ? { badge: copy.pickerUnavailable, disabled: true } : {}),
        current: isCurrent,
        keywords: [choice.provider, choice.modelId, choice.label ?? ""],
      };
    });

    const initial = pickerItems.find((item) => item.current)?.id;
    return openPickerInternal<ModelChoice>({
      title: pickerOpts.title ?? copy.modelPickerTitle,
      subtitle: copy.modelPickerSubtitle,
      emptyMessage: copy.modelPickerEmpty,
      items: pickerItems,
      ...(initial !== undefined ? { initialSelectedId: initial } : {}),
      ...(pickerOpts.saveHint !== undefined ? { saveHint: pickerOpts.saveHint } : {}),
      searchable: true,
    }).then((picked) => {
      if (!picked) return null;
      return picked.saveDefault ? { ...picked.value, saveDefault: true } : picked.value;
    });
  }

  function openHelpInternal(): void {
    if (disposed || suspended) return;
    if (activeOverlay?.kind === "help") {
      closeOverlayInternal();
      return;
    }
    if (promptPanel.isActive() || pendingPromptResolver !== null) {
      resolveActivePrompt(null, false);
    }
    closeOverlayInternal();
    closeAltScreenSearch();
    disarmExitConfirm();
    cancelEditorPendingInput();

    let handle: OverlayHandle | null = null;
    const overlay = new HelpOverlay(
      theme,
      copy,
      customShortcuts,
      () => {
        if (activeOverlay?.handle === handle) activeOverlay = null;
        handle?.hide();
        syncLayout();
        syncFooter();
        syncFocus();
        requestRender();
      },
      () => terminal.rows,
    );
    handle = tui.showOverlay(overlay, BOTTOM_PANEL_OVERLAY_OPTIONS);
    activeOverlay = {
      kind: "help",
      handle,
      cancel: () => {},
    };
    syncFooter();
    requestRender();
  }

  // Pre/post-viewport input guard wrapping pi-tui's first-registered TuiAltScreen listener:
  // prevents wheel events, mouse noise, and Ctrl+Shift+F transcript search from stealing focus
  // from sensitive prompts or overlays, and restores layout/focus when transcript search closes.
  handleGuardedInput = (data, forward) => {
    if (!running || suspended || disposed) return;

    if (promptPanel.isActive()) {
      if (isMouseOrFocusSequence(data) || isKeyRelease(data)) {
        return;
      }
      if (getKeybindings().matches(data, "tui.altScreen.search")) {
        return;
      }
      promptPanel.handleInput(data);
      requestRender();
      return;
    }

    if (activeOverlay !== null) {
      if (isWheelSequence(data)) {
        return;
      }
      if (getKeybindings().matches(data, "tui.altScreen.search")) {
        return;
      }
      forward(data);
      return;
    }

    const hadAltScreenSearch = hasAltScreenSearch();
    if (
      !hadAltScreenSearch &&
      (approvalPanel.isActive() ||
        editor.isHistorySearchActive() ||
        editor.isShowingAutocomplete() ||
        inBracketedPaste ||
        editor.isPasteBurstActive()) &&
      getKeybindings().matches(data, "tui.altScreen.search")
    ) {
      return;
    }

    forward(data);

    const hasSearchNow = hasAltScreenSearch();
    if (hadAltScreenSearch && !hasSearchNow) {
      syncLayout();
      syncFooter();
      syncFocus();
      requestRender();
    } else if (!hadAltScreenSearch && hasSearchNow) {
      syncFooter();
      requestRender();
    }
  };

  // Global key routing with clear precedence: Overlay > Prompt > Approval > Editor.
  tui.addInputListener((data) => {
    if (!running || suspended || disposed) return { consume: true };

    // 1. Overlays (host picker/help or pi-tui transcript search) own all input while open,
    //    except Ctrl+C when a mouse text selection is active so copy never closes the overlay.
    if (activeOverlay !== null || tui.hasOverlay()) {
      if (isKeyRelease(data)) return undefined;
      if (isCtrlC(data) && tui.hasActiveSelection()) {
        copyActiveSelection();
        return { consume: true };
      }
      if (activeOverlay === null && isCtrlC(data)) {
        closeAltScreenSearch();
        return { consume: true };
      }
      return undefined;
    }

    // 2. Inline prompt mode (defense-in-depth alongside handleGuardedInput): consume ALL
    //    input directly so secrets never reach approvals, global shortcuts, editor, or onDebug.
    if (promptPanel.isActive()) {
      if (isMouseOrFocusSequence(data) || isKeyRelease(data)) return { consume: true };
      promptPanel.handleInput(data);
      requestRender();
      return { consume: true };
    }

    // 3. Approval mode: copy selection on Ctrl+C without denying, allow Ctrl+O / Ctrl+T
    //    inspection, suppress Ctrl+D leave, route rest to ApprovalPanel.
    if (approvalPanel.isActive()) {
      if (isKeyRelease(data)) return undefined;
      if (isCtrlC(data) && tui.hasActiveSelection()) {
        copyActiveSelection();
        return { consume: true };
      }
      if (isCtrlO(data)) {
        toggleTools();
        return { consume: true };
      }
      if (isCtrlT(data)) {
        toggleThinking();
        return { consume: true };
      }
      if (isCtrlD(data)) {
        return { consume: true };
      }
      return undefined;
    }

    if (isKeyRelease(data)) return undefined;

    if (matchesKey(data, "enter") && performance.now() < composerEnterFrom) {
      composerEnterFrom = performance.now() + enterAfterApprovalMs;
      return { consume: true };
    }
    // Somebody writes on: the next Enter is meant for the message again.
    if (isMessageText(data)) composerEnterFrom = 0;

    // 4. Focused editor modal search and paste input take precedence over global shortcuts.
    if (tui.getFocusedComponent() === editor) {
      const isBracketedPaste = trackBracketedPasteChunk(data);
      if (isBracketedPaste || editor.isPasteBurstActive() || isUnbracketedMultilineChunk(data)) {
        if (exitConfirmArmed) {
          disarmExitConfirm();
        }
        return undefined;
      }
      if (editor.isHistorySearchActive()) {
        if (isCtrlC(data) && tui.hasActiveSelection()) {
          copyActiveSelection();
          return { consume: true };
        }
        if (exitConfirmArmed) {
          disarmExitConfirm();
        }
        return undefined;
      }
    }

    // 5. Normal editor mode global shortcuts.
    if (isCtrlO(data)) {
      disarmExitConfirm();
      toggleTools();
      return { consume: true };
    }

    if (isCtrlT(data)) {
      disarmExitConfirm();
      toggleThinking();
      return { consume: true };
    }

    if (isCtrlL(data)) {
      disarmExitConfirm();
      editor.dismissAutocomplete();
      emitIntent({ type: "open-model-picker" });
      if (autoOpenModelPicker && activeOverlay === null && models.length > 0) {
        void openModelPickerInternal().then((chosen) => {
          if (chosen && !disposed) {
            emitIntent({
              type: "select-model",
              provider: chosen.provider,
              modelId: chosen.modelId,
            });
          }
        });
      }
      return { consume: true };
    }

    if (isShiftCtrlP(data)) {
      if (editor.isShowingAutocomplete()) return undefined;
      disarmExitConfirm();
      emitIntent({ type: "cycle-model", direction: -1 });
      return { consume: true };
    }

    if (isCtrlP(data)) {
      if (editor.isShowingAutocomplete()) return undefined;
      disarmExitConfirm();
      emitIntent({ type: "cycle-model", direction: 1 });
      return { consume: true };
    }

    if (isShiftTab(data)) {
      if (editor.isShowingAutocomplete()) return undefined;
      disarmExitConfirm();
      emitIntent({ type: "cycle-thinking" });
      return { consume: true };
    }

    if (isCtrlG(data)) {
      disarmExitConfirm();
      editor.dismissAutocomplete();
      emitIntent({ type: "open-external-editor", draft: editor.getExpandedText() });
      return { consume: true };
    }

    if (
      matchesKey(data, "ctrl+x") &&
      editor.getText().length === 0 &&
      !editor.isShowingAutocomplete()
    ) {
      disarmExitConfirm();
      emitIntent({ type: "copy-last" });
      return { consume: true };
    }

    if (isHelpKey(data)) {
      disarmExitConfirm();
      editor.dismissAutocomplete();
      openHelpInternal();
      emitIntent({ type: "open-help" });
      return { consume: true };
    }

    if (isEscape(data)) {
      if (editor.isShowingAutocomplete()) {
        // Let Editor cancel autocomplete cleanly.
        return undefined;
      }
      if (exitConfirmArmed) {
        disarmExitConfirm();
        return { consume: true };
      }
      if (activity.status !== "idle" && activity.interruptible !== false) {
        emitIntent({ type: "interrupt" });
        return { consume: true };
      }
      if (tui.hasActiveSelection()) {
        tui.resetTextSelection();
        requestRender();
      }
      return { consume: true };
    }

    if (isCtrlC(data)) {
      if (tui.hasActiveSelection()) {
        copyActiveSelection();
        return { consume: true };
      }
      if (editor.getText().length > 0) {
        editor.dismissAutocomplete();
        editor.setText("");
        disarmExitConfirm();
        requestRender();
        return { consume: true };
      }
      if (activity.status !== "idle" && activity.interruptible !== false) {
        disarmExitConfirm();
        emitIntent({ type: "interrupt" });
        return { consume: true };
      }
      if (exitConfirmArmed) {
        cancelEditorPendingInput();
        disarmExitConfirm();
        emitIntent({ type: "leave", reason: "ctrl-c" });
        return { consume: true };
      }
      armExitConfirm();
      return { consume: true };
    }

    // Any other key disarms the idle Ctrl+C exit confirmation.
    if (exitConfirmArmed) {
      disarmExitConfirm();
    }

    return undefined;
  });

  // Apply initial state snapshot.
  if (options.initialState?.items) {
    transcript.setItems(options.initialState.items);
    syncToolItems(options.initialState.items);
  }
  activityBar.update(activity, copy);
  queueBar.update(queued, copy);
  if (options.initialState?.approval) {
    approvalPanel.setRequest(options.initialState.approval);
  }
  syncLayout();
  syncFooter();
  syncFocus();

  const restoreRawStdin = (): void => {
    if (!ownsProcessTerminal) return;
    try {
      process.stdin.pause();
    } catch {
      // Ignore pause errors during teardown.
    }
    try {
      if (process.stdin.isTTY && process.stdin.setRawMode) {
        process.stdin.setRawMode(false);
      }
    } catch {
      // Ignore raw-mode restore errors during teardown.
    }
  };

  const restoreAltScreenFallback = (): void => {
    if (typeof terminal.restoreOnExit === "function") {
      try {
        terminal.restoreOnExit(ALT_SCREEN_RESTORE_PREFIX, ALT_SCREEN_RESTORE_SUFFIX);
        return;
      } catch {
        // Fall through to terminal.write fallback.
      }
    }
    try {
      terminal.write(`${ALT_SCREEN_RESTORE_PREFIX}\x1b[?2004l${ALT_SCREEN_RESTORE_SUFFIX}`);
    } catch {
      // Ignore fallback write errors during teardown.
    }
  };

  /**
   * Synchronously restore terminal modes on OS signals, stdin EOF/close, uncaught fatal
   * exceptions, or abrupt `process.exit()` without sending abort or approval decisions.
   */
  const restoreTerminalImmediately = (
    reason: LifecycleRestoreReason,
    willTerminate: boolean,
  ): boolean => {
    if (!running || suspended) return false;
    running = false;
    clearPendingPrompt();
    cancelEditorPendingInput();
    disarmExitConfirm();
    clearFooterFlashInternal(false);
    setActivityBarRunning(false);
    activityBar.stopTimer();
    stopLiveToolPolling();

    if (reason === "exit") {
      // TuiBase's exit listener (registered in tui.start() before our lifecycle guard)
      // already called terminal.restoreOnExit() synchronously if supported. Fall back
      // to tui.stop({ preserveScreen: true }) when the terminal has no restoreOnExit,
      // and always restore raw stdin.
      if (typeof terminal.restoreOnExit !== "function") {
        try {
          tui.stop({ preserveScreen: true });
        } catch {
          restoreAltScreenFallback();
        }
      } else {
        restoreRawStdin();
      }
      return true;
    }

    let stoppedCleanly = false;
    try {
      tui.stop({ preserveScreen: true });
      stoppedCleanly = true;
    } catch {
      // Fall through to synchronous fallback restoration below.
    }

    if (!stoppedCleanly) {
      restoreAltScreenFallback();
      restoreRawStdin();
    } else if (willTerminate && ownsProcessTerminal) {
      // Flush idempotent alt-screen/mouse/cursor/bracketed-paste restoration synchronously to fd 1;
      // tui.stop() already cleared keyboard protocol flags so Kitty is not double-popped.
      restoreAltScreenFallback();
      restoreRawStdin();
    }

    return true;
  };

  const lifecycleGuard = createTerminalLifecycleGuard({
    enabled: enableProcessHooks,
    attachStdin: ownsProcessTerminal,
    onRestore: (reason, context) => {
      const restored = restoreTerminalImmediately(reason, context.willTerminate);
      if (restored && reason === "eof" && !disposed) {
        emitIntent({ type: "leave", reason: "eof" });
      }
    },
  });

  function start(): void {
    if (disposed || running) return;
    suspended = false;
    syncLayout();
    syncFocus();
    // After a suspension the approval may have waited behind another program.
    if (approvalPanel.isActive()) approvalPanel.startGuard();
    try {
      tui.start();
    } catch (err) {
      try {
        tui.stop({ preserveScreen: true });
      } catch {
        restoreAltScreenFallback();
        restoreRawStdin();
      }
      throw err;
    }
    running = true;
    setActivityBarRunning(!approvalPanel.isActive() && !promptPanel.isActive());
    // Install after tui.start() so TuiBase's own exit restore runs first on process.exit().
    lifecycleGuard.install();
  }

  function stopInternal(): void {
    lifecycleGuard.uninstall();
    resolveActivePrompt(null, false);
    cancelEditorPendingInput();
    disarmExitConfirm();
    clearFooterFlashInternal(false);
    setActivityBarRunning(false);
    activityBar.stopTimer();
    stopLiveToolPolling();
    if (!running) return;
    try {
      tui.stop({ preserveScreen: true });
    } catch (err) {
      restoreAltScreenFallback();
      restoreRawStdin();
      throw err;
    } finally {
      running = false;
    }
  }

  function stop(_stopOptions?: { readonly preserveScreen?: boolean }): void {
    suspended = false;
    stopInternal();
  }

  async function dispose(): Promise<void> {
    if (disposed) return;
    disposed = true;
    suspended = false;
    try {
      cancelEditorPendingInput();
      disarmExitConfirm();
      clearFooterFlashInternal(false);
      setActivityBarRunning(false);
      activityBar.stopTimer();
      stopLiveToolPolling();

      if (activeOverlay !== null) {
        const current = activeOverlay;
        activeOverlay = null;
        current.cancel();
        try {
          current.handle.hide();
        } catch {
          // Ignore overlay cleanup failures during dispose.
        }
      }

      if (approvalPanel.isActive()) {
        const active = approvalPanel.getActiveRequest()!;
        resolveActiveApproval({ id: active.id, decision: "deny", optionId: "deny" }, false);
      }

      clearPendingPrompt();

      if (running) {
        try {
          await terminal.drainInput(150, 30);
        } catch {
          // Best-effort input drain before stopping raw mode.
        }
      }

      lifecycleGuard.uninstall();

      if (running) {
        try {
          tui.stop({ preserveScreen: true });
        } catch {
          // Best-effort stop; restore alt-screen modes and raw stdin if needed.
          restoreAltScreenFallback();
          restoreRawStdin();
        } finally {
          running = false;
        }
      }
    } finally {
      lifecycleGuard.uninstall();
    }
  }

  function suspend(): void {
    if (!running || suspended || disposed) return;
    stopInternal();
    suspended = true;
  }

  function resume(): void {
    if (!suspended || disposed) return;
    suspended = false;
    start();
    tui.invalidate();
    if (running) {
      tui.renderNow(true);
      syncLiveToolPolling();
    }
  }

  async function runSuspended<T>(fn: () => Promise<T> | T): Promise<T> {
    const didSuspend = running && !suspended && !disposed;
    if (didSuspend) suspend();
    try {
      return await fn();
    } finally {
      if (didSuspend && suspended && !disposed) {
        resume();
      }
    }
  }

  function setLocale(nextLocale: ScreenLocale): void {
    if (locale === nextLocale) return;
    locale = nextLocale;
    copy = getScreenCopy(locale);
    transcript.updateRenderOptions({ copy });
    activityBar.update(activity, copy);
    syncLiveToolPolling();
    queueBar.update(queued, copy);
    approvalPanel.setCopy(copy);
    promptPanel.setLocale(locale);
    editor.setLocale(locale);
    syncFooter();
    requestRender();
  }

  function setWorkspace(workspace: { readonly path?: string; readonly remote?: boolean }): void {
    if (workspace.path !== undefined) workspacePath = workspace.path;
    if (workspace.remote !== undefined) workspaceRemote = workspace.remote;
    autocomplete.setWorkspace(workspace);
  }

  function setFooter(nextFooter: FooterState): void {
    footerState = nextFooter;
    if (nextFooter.remote !== undefined || nextFooter.workspace !== undefined) {
      setWorkspace({
        ...(nextFooter.workspace !== undefined ? { path: nextFooter.workspace } : {}),
        ...(nextFooter.remote !== undefined ? { remote: nextFooter.remote } : {}),
      });
    }
    syncFooter();
    requestRender();
  }

  function setApproval(request: ApprovalRequest | null): void {
    if (request === null) {
      if (approvalPanel.isActive()) {
        const active = approvalPanel.getActiveRequest()!;
        resolveActiveApproval({ id: active.id, decision: "deny", optionId: "deny" }, false);
      }
      return;
    }
    // Resolve any superseded pending promise cleanly before replacing the request.
    if (pendingApprovalResolver && approvalPanel.isActive()) {
      const prev = approvalPanel.getActiveRequest()!;
      const prevResolver = pendingApprovalResolver;
      pendingApprovalResolver = null;
      prevResolver({ id: prev.id, decision: "deny", optionId: "deny" });
    }
    disarmExitConfirm();
    cancelEditorPendingInput();
    editor.dismissAutocomplete();
    approvalPanel.setRequest(request);
    syncLayout();
    syncFooter();
    syncFocus();
    requestRender();
  }

  function requestApproval(
    request: ApprovalRequest,
    keepOpen?: () => boolean,
  ): Promise<ApprovalResult> {
    if (disposed) {
      return Promise.resolve({ id: request.id, decision: "deny", optionId: "deny" });
    }
    setApproval(request);
    keepAnsweredApproval = keepOpen ?? null;
    return new Promise<ApprovalResult>((resolve) => {
      pendingApprovalResolver = resolve;
    });
  }

  function update(patch: ScreenState): void {
    let shouldResetHistory = false;
    if (patch.banner !== undefined) {
      if (applyBannerChange(patch.banner)) {
        shouldResetHistory = true;
      }
    }
    if (patch.items !== undefined) {
      transcript.setItems(patch.items);
      syncToolItems(patch.items);
      if (patch.items.length === 0) {
        shouldResetHistory = true;
      }
    }
    if (shouldResetHistory) {
      resetHistoryViewForNewConversation();
    }
    if (patch.queued !== undefined) {
      queued = patch.queued;
      queueBar.update(queued, copy);
    }
    if (patch.activity !== undefined) {
      activity = patch.activity;
      activityBar.update(activity, copy);
    }
    if (patch.footer !== undefined) {
      footerState = patch.footer;
      if (patch.footer.remote !== undefined || patch.footer.workspace !== undefined) {
        setWorkspace({
          ...(patch.footer.workspace !== undefined ? { path: patch.footer.workspace } : {}),
          ...(patch.footer.remote !== undefined ? { remote: patch.footer.remote } : {}),
        });
      }
    }
    if (patch.commands !== undefined) {
      autocomplete.setCommands(patch.commands);
    }
    if (patch.models !== undefined) {
      models = patch.models;
    }
    if (patch.toolsExpanded !== undefined && patch.toolsExpanded !== toolsExpanded) {
      toolsExpanded = patch.toolsExpanded;
      transcript.updateRenderOptions({ toolsExpanded });
    }
    if (patch.thinkingVisible !== undefined && patch.thinkingVisible !== thinkingVisible) {
      thinkingVisible = patch.thinkingVisible;
      transcript.updateRenderOptions({ thinkingVisible });
    }
    if (patch.editorPlaceholder !== undefined) {
      editor.setPlaceholder(patch.editorPlaceholder);
    }
    if (patch.approval !== undefined && (patch.approval !== null || approvalPanel.isActive())) {
      setApproval(patch.approval);
    } else {
      syncLiveToolPolling();
      syncFooter();
      requestRender();
    }
  }

  return {
    start,
    stop,
    dispose,
    isRunning: () => running,
    suspend,
    resume,
    runSuspended,

    update,
    setBanner: (banner: SessionBanner | null) => {
      if (applyBannerChange(banner)) {
        resetHistoryViewForNewConversation();
      }
      requestRender();
    },
    setTranscript: (items: readonly TranscriptItem[]) => {
      transcript.setItems(items);
      syncToolItems(items);
      if (items.length === 0) {
        resetHistoryViewForNewConversation();
      }
      syncLiveToolPolling();
      syncFooter();
      requestRender();
    },
    upsertItem: (item: TranscriptItem) => {
      transcript.upsertItem(item);
      if (item.kind === "tool") {
        if (!toolItemIds.has(item.id)) {
          toolItemIds.add(item.id);
          syncFooter();
        }
      } else if (toolItemIds.delete(item.id)) {
        syncFooter();
      }
      syncLiveToolPolling();
      requestRender();
    },
    removeItem: (id: string) => {
      transcript.removeItem(id);
      if (toolItemIds.delete(id)) {
        syncFooter();
      }
      syncLiveToolPolling();
      requestRender();
    },
    clearTranscript: () => {
      transcript.clearItems();
      if (toolItemIds.size > 0) {
        toolItemIds.clear();
        syncFooter();
      }
      resetHistoryViewForNewConversation();
      syncLiveToolPolling();
      requestRender();
    },
    setQueued: (nextQueued: readonly QueuedMessage[]) => {
      queued = nextQueued;
      queueBar.update(queued, copy);
      requestRender();
    },
    setActivity: (nextActivity: ScreenActivity) => {
      activity = nextActivity;
      activityBar.update(activity, copy);
      syncLiveToolPolling();
      syncFooter();
      requestRender();
    },
    setFooter,
    flashFooter: flashFooterInternal,
    clearFooterFlash: () => clearFooterFlashInternal(true),
    setCommands: (commands: readonly ScreenSlashCommand[]) => {
      autocomplete.setCommands(commands);
    },
    setModels: (nextModels: readonly ModelChoice[]) => {
      models = nextModels;
    },
    setLocale,
    setWorkspace,
    setToolsExpanded: (expanded: boolean) => {
      if (toolsExpanded === expanded) return;
      toolsExpanded = expanded;
      transcript.updateRenderOptions({ toolsExpanded });
      syncLiveToolPolling();
      syncFooter();
      requestRender();
    },
    setThinkingVisible: (visible: boolean) => {
      if (thinkingVisible === visible) return;
      thinkingVisible = visible;
      transcript.updateRenderOptions({ thinkingVisible });
      requestRender();
    },
    getToolsExpanded: () => toolsExpanded,
    getThinkingVisible: () => thinkingVisible,

    getDraft: () => editor.getText(),
    getExpandedDraft: () => editor.getExpandedText(),
    setDraft: (text: string) => {
      cancelEditorPendingInput();
      editor.setText(text);
      requestRender();
    },
    insertDraftText: (text: string) => {
      cancelEditorPendingInput();
      editor.insertTextAtCursor(text);
      requestRender();
    },
    addHistory: (text: string) => {
      editor.addToHistory(text);
    },

    requestApproval,
    setApproval,
    clearApproval: () => setApproval(null),
    hasActiveApproval: () => approvalPanel.isActive(),

    promptInput: promptInputInternal,

    openPicker: openPickerInternal,
    openModelPicker: openModelPickerInternal,
    openHelp: openHelpInternal,
    closeOverlay: closeOverlayInternal,
    hasOverlay: () => activeOverlay !== null,

    onIntent: (listener: (intent: ScreenIntent) => void) => {
      intentListeners.add(listener);
      return () => {
        intentListeners.delete(listener);
      };
    },
    renderNow: (force = false) => {
      if (!running || suspended || disposed) return;
      tui.renderNow(force);
      syncLiveToolPolling();
    },
    requestRender,
    getRenderedLines: (width?: number) => {
      const targetWidth = width ?? terminal.columns;
      return tui.render(targetWidth);
    },
  };
}

export { sanitizeLines, sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
export { isDiffContent, styleDiffLine } from "./diff.js";
export { getScreenCopy, type ScreenCopy } from "./copy.js";
export { createScreenTheme, detectColorSupport, type ScreenTheme } from "./theme.js";
export { PenguinAutocompleteProvider, extractAtToken } from "./autocomplete.js";
export {
  FOOTER_TWO_ROW_MIN_ROWS,
  formatCompactTokens,
  shortenWorkspacePath,
  type FooterContext,
  type FooterHintMode,
} from "./footer.js";
export {
  MIN_STICKY_BODY_ROWS,
  MIN_STICKY_HISTORY_ROWS,
  formatStickyPromptLine,
  type StickyPromptBlock,
  type StickyPromptLayoutIndex,
  type StickyPromptMatch,
  type StickyPromptRecord,
  type StickyViewportState,
  type TranscriptAnchor,
} from "./sticky-prompt.js";
export type {
  ApprovalOption,
  ApprovalRequest,
  ApprovalResult,
  AssistantTranscriptItem,
  CompletionOption,
  FooterFlash,
  FooterFlashOptions,
  FooterState,
  HelpShortcut,
  ModelChoice,
  NoticeTone,
  NoticeTranscriptItem,
  OpenModelPickerOptions,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  PromptInputOptions,
  QueuedMessage,
  ScreenActivity,
  ScreenIntent,
  ScreenLocale,
  ScreenSlashCommand,
  ScreenState,
  SessionBanner,
  ToolRunStatus,
  ToolTranscriptItem,
  TranscriptItem,
  TuiScreenOptions,
  UsageSummary,
  UserTranscriptItem,
  WorkspacePathEntry,
  WorkspacePathProvider,
} from "./types.js";
