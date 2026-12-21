/**
 * TUI `/permissions` command parsing, localized approval-mode picker, deliberate confirmation
 * before broadening to `allow-all`, and guarded `PATCH /api/sessions/:id { approvalMode }`
 * updates (preserving lazy creation for pending sessions).
 */
import type { ApprovalMode } from "@prismshadow/penguin-server/api";
import type { Messages, SessionResponse } from "@prismshadow/penguin-server/cli";
import type { InteractiveSession } from "@prismshadow/penguin-cli-runtime/interactive/session";
import type { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { activeApprovalMode, type ScreenSyncController } from "./chrome.js";
import type { TuiCopy } from "./copy.js";
import type { LaunchController } from "./launch.js";
import type {
  NoticeTone,
  PenguinTuiScreen,
  PickerItem,
  PickerOptions,
  ScreenLocale,
} from "./screen/types.js";
import type { SettingsChildPicker } from "./settings-menu.js";

const enc = encodeURIComponent;

/** The four server-supported tool approval modes, ordered for clear inspection in `/permissions`. */
export const APPROVAL_MODES: readonly ApprovalMode[] = [
  "always-ask",
  "read-only",
  "allow-all",
  "deny-all",
];

const MODE_STRICTNESS: Readonly<Record<ApprovalMode, number>> = {
  "allow-all": 0,
  "read-only": 1,
  "always-ask": 2,
  "deny-all": 3,
};

function isTightening(currentMode: string | undefined, targetMode: ApprovalMode): boolean {
  if (!isApprovalMode(currentMode)) {
    return targetMode !== "allow-all";
  }
  return MODE_STRICTNESS[targetMode] > MODE_STRICTNESS[currentMode];
}

/** Parsed argument result for `/permissions [mode]`. */
export type PermissionsCommandResult =
  | { readonly ok: true; readonly mode: ApprovalMode | null }
  | { readonly ok: false; readonly value: string };

/** Type guard for the four server approval modes. */
export function isApprovalMode(value: unknown): value is ApprovalMode {
  return typeof value === "string" && (APPROVAL_MODES as readonly string[]).includes(value);
}

/**
 * Parses `/permissions` or `/permissions <mode>` without colliding with prefixes such as
 * `/permissionsx`. Unknown arguments return `{ ok: false }` so they are never sent as chat text.
 */
export function parsePermissionsCommand(
  text: string,
): { readonly kind: "permissions"; readonly result: PermissionsCommandResult } | null {
  const trimmed = text.trim();
  if (trimmed === "/permissions") {
    return { kind: "permissions", result: { ok: true, mode: null } };
  }
  if (!trimmed.startsWith("/permissions")) return null;
  const rest = trimmed.slice("/permissions".length);
  if (!/^\s/.test(rest)) return null;
  const arg = rest.trim();
  if (arg.length === 0) {
    return { kind: "permissions", result: { ok: true, mode: null } };
  }
  if (isApprovalMode(arg)) {
    return { kind: "permissions", result: { ok: true, mode: arg } };
  }
  return { kind: "permissions", result: { ok: false, value: arg } };
}

interface ModeCopy {
  readonly description: string;
  readonly detail: string;
}

interface PermissionsCopy {
  readonly title: string;
  readonly liveSubtitle: string;
  readonly pendingSubtitle: string;
  readonly modes: Readonly<Record<ApprovalMode, ModeCopy>>;
  readonly confirmTitle: string;
  readonly confirmSubtitle: string;
  readonly confirmCancelLabel: string;
  readonly confirmCancelDetail: string;
  readonly confirmEnableLabel: string;
  readonly confirmEnableDesc: string;
  readonly confirmEnableDetail: string;
  readonly serverDefaultLabel: string;
  readonly alreadyCurrent: (mode: ApprovalMode) => string;
  readonly updated: (mode: ApprovalMode) => string;
  readonly pendingUpdated: (mode: ApprovalMode) => string;
  readonly invalidMode: (value: string) => string;
}

const EN_PERMISSIONS_COPY: PermissionsCopy = {
  title: "Permissions (approval mode)",
  liveSubtitle: "Applies immediately to this Session; Project command policy still applies",
  pendingSubtitle: "Applies when the next Session is created; Project command policy still applies",
  modes: {
    "always-ask": {
      description: "Ask before every tool call",
      detail: "Prompts for approval on every tool call. Project command policy still applies.",
    },
    "read-only": {
      description: "Auto-allow reads; ask for writes & commands",
      detail:
        "Auto-approves read-only tools and asks for approval on writes or unknown tools. Project command policy still applies.",
    },
    "allow-all": {
      description: "Auto-allow tool calls (requires confirmation)",
      detail: "Auto-approves tool calls without prompting. Project command policy still applies.",
    },
    "deny-all": {
      description: "Deny every tool call automatically",
      detail: "Automatically denies every tool call without prompting.",
    },
  },
  confirmTitle: "Confirm allow-all permissions",
  confirmSubtitle:
    "Writes and commands will run without per-call prompts (Project command policy still applies).",
  confirmCancelLabel: "Cancel (keep current mode)",
  confirmCancelDetail: "Return without changing the approval mode.",
  confirmEnableLabel: "Enable allow-all",
  confirmEnableDesc: "Broaden to auto-approve tool calls",
  confirmEnableDetail: "Switch approval mode to allow-all. Project command policy still applies.",
  serverDefaultLabel: "server default",
  alreadyCurrent: (mode) => `Approval mode is already ${mode}.`,
  updated: (mode) => `Approval mode set to ${mode}.`,
  pendingUpdated: (mode) => `Approval mode set to ${mode} for the next Session.`,
  invalidMode: (value) =>
    `Unknown approval mode "${value}". Use always-ask, read-only, allow-all, or deny-all.`,
};

const ZH_PERMISSIONS_COPY: PermissionsCopy = {
  title: "权限模式（工具审批）",
  liveSubtitle: "立即对当前 Session 生效；Project 命令策略仍然生效",
  pendingSubtitle: "将在创建下一个 Session 时生效；Project 命令策略仍然生效",
  modes: {
    "always-ask": {
      description: "每次工具调用前询问",
      detail: "每次工具调用都会请求审批确认。Project 命令策略仍然生效。",
    },
    "read-only": {
      description: "只读自动放行，写入与命令需审批",
      detail: "只读工具自动放行，写入或未知权限工具会请求审批确认。Project 命令策略仍然生效。",
    },
    "allow-all": {
      description: "自动放行工具调用（切换前需确认）",
      detail: "自动批准工具调用，不再逐次弹窗。Project 命令策略仍然生效。",
    },
    "deny-all": {
      description: "自动拒绝所有工具调用",
      detail: "自动拒绝全部工具调用，不再弹窗确认。",
    },
  },
  confirmTitle: "确认切换为 allow-all 权限模式",
  confirmSubtitle: "文件写入与命令将不再逐次询问审批（Project 命令策略仍然生效）。",
  confirmCancelLabel: "取消（保持当前模式）",
  confirmCancelDetail: "返回且不修改当前审批模式。",
  confirmEnableLabel: "确认开启 allow-all",
  confirmEnableDesc: "放宽为自动批准工具调用",
  confirmEnableDetail: "将审批模式切换为 allow-all。Project 命令策略仍然生效。",
  serverDefaultLabel: "服务端默认",
  alreadyCurrent: (mode) => `当前审批模式已是 ${mode}。`,
  updated: (mode) => `审批模式已切换为 ${mode}。`,
  pendingUpdated: (mode) => `已将下一个 Session 的审批模式设为 ${mode}。`,
  invalidMode: (value) =>
    `未知的审批模式「${value}」。请使用 always-ask、read-only、allow-all 或 deny-all。`,
};

function getPermissionsCopy(locale: ScreenLocale): PermissionsCopy {
  return locale === "zh" ? ZH_PERMISSIONS_COPY : EN_PERMISSIONS_COPY;
}

/** Builds the localized 4-mode `/permissions` picker highlighting the active approval mode. */
export function buildPermissionsPickerOptions(
  currentMode: string | undefined,
  isPending: boolean,
  locale: ScreenLocale,
): PickerOptions<ApprovalMode> {
  const pc = getPermissionsCopy(locale);
  const items: PickerItem<ApprovalMode>[] = APPROVAL_MODES.map((mode) => ({
    id: mode,
    label: mode,
    description: pc.modes[mode].description,
    detail: pc.modes[mode].detail,
    current: currentMode === mode,
    value: mode,
  }));
  return {
    title: pc.title,
    subtitle: isPending ? pc.pendingSubtitle : pc.liveSubtitle,
    items,
    initialSelectedId: isApprovalMode(currentMode) ? currentMode : "always-ask",
    searchable: false,
  };
}

/**
 * Builds the explicit deliberate confirmation overlay shown before broadening to `allow-all`.
 * Focus starts on Cancel so accidental Enter or Esc never broadens permissions.
 */
export function buildAllowAllConfirmOptions(
  currentMode: string | undefined,
  locale: ScreenLocale,
): PickerOptions<boolean> {
  const pc = getPermissionsCopy(locale);
  return {
    title: pc.confirmTitle,
    subtitle: pc.confirmSubtitle,
    items: [
      {
        id: "cancel",
        label: pc.confirmCancelLabel,
        description: currentMode ?? pc.serverDefaultLabel,
        detail: pc.confirmCancelDetail,
        value: false,
      },
      {
        id: "confirm",
        label: pc.confirmEnableLabel,
        description: pc.confirmEnableDesc,
        detail: pc.confirmEnableDetail,
        value: true,
      },
    ],
    initialSelectedId: "cancel",
    searchable: false,
  };
}

export interface PermissionsControllerDeps {
  readonly locale: ScreenLocale;
  readonly t: Messages;
  readonly copy: TuiCopy;
  readonly launch: LaunchController;
  readonly chrome: ScreenSyncController;
  readonly getScreen: () => PenguinTuiScreen | undefined;
  readonly getSession: () => InteractiveSession;
  readonly getTranscript: () => Transcript;
  readonly getGeneration: () => number;
  readonly isLeaving: () => boolean;
  readonly isApprovalActive: () => boolean;
  readonly guardOverlayAllowed: () => boolean;
  readonly nextOverlayToken: () => number;
  readonly isOverlayCurrent: (gen: number, token: number) => boolean;
  readonly addNotice: (text: string, tone?: NoticeTone) => void;
  readonly flashNotice?: (text: string, tone?: NoticeTone) => void;
  readonly addErrorNotice: (err: unknown) => void;
}

export interface PermissionsController {
  openPicker: SettingsChildPicker;
  handleCommand(result: PermissionsCommandResult, gen: number): Promise<void>;
  getTightenFailureSeq(): number;
}

/** Coordinates `/permissions` selection, broadening confirmation, PATCH, and stale guards. */
export function createPermissionsController(
  deps: PermissionsControllerDeps,
): PermissionsController {
  const pc = getPermissionsCopy(deps.locale);
  let requestSeq = 0;
  let pendingWrites = 0;
  let tightenFailureSeq = 0;

  const flashNotice = (text: string, tone: NoticeTone = "success"): void => {
    if (deps.flashNotice) {
      deps.flashNotice(text, tone);
    } else {
      deps.addNotice(text, tone);
    }
  };

  const hasPendingApproval = (): boolean =>
    deps.isApprovalActive() || deps.getTranscript().pendingApprovals.size > 0;

  const guardEditable = (): boolean => {
    if (deps.isLeaving()) return false;
    if (hasPendingApproval()) {
      deps.addNotice(deps.copy.notices.approvalInProgress, "warning");
      return false;
    }
    if (!deps.guardOverlayAllowed()) return false;
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.copy.notices.busyCannotRun("/permissions"), "warning");
      return false;
    }
    return true;
  };

  const confirmAllowAll = async (
    currentMode: string | undefined,
    gen: number,
    token: number,
  ): Promise<boolean> => {
    const screen = deps.getScreen();
    if (!screen) return false;
    const picked = await screen.openPicker(buildAllowAllConfirmOptions(currentMode, deps.locale));
    return picked?.value === true && deps.isOverlayCurrent(gen, token);
  };

  const commitMode = async (targetMode: ApprovalMode, gen: number): Promise<void> => {
    if (deps.isLeaving() || gen !== deps.getGeneration()) return;

    const session = deps.getSession();
    const currentMode = activeApprovalMode(session);
    const tightening = isTightening(currentMode, targetMode);
    if (hasPendingApproval()) {
      if (tightening) tightenFailureSeq += 1;
      deps.addNotice(deps.copy.notices.approvalInProgress, "warning");
      return;
    }
    if (deps.launch.isBusy()) {
      if (tightening) tightenFailureSeq += 1;
      deps.addNotice(deps.copy.notices.busyCannotRun("/permissions"), "warning");
      return;
    }

    if (currentMode === targetMode) {
      deps.addNotice(pc.alreadyCurrent(targetMode), "muted");
      return;
    }

    const seq = ++requestSeq;

    // Pending session without a server Session yet: store preference without triggering creation.
    if (session.session === null) {
      if (session.pending !== null) {
        session.pending.approvalMode = targetMode;
      }
      flashNotice(pc.pendingUpdated(targetMode), "success");
      deps.chrome.sync();
      return;
    }

    const liveSession = session.session;
    const sessionId = liveSession.sessionId;
    try {
      const response = await session.client.request<SessionResponse>(
        "PATCH",
        `/api/sessions/${enc(sessionId)}`,
        { approvalMode: targetMode },
      );
      if (
        deps.isLeaving() ||
        gen !== deps.getGeneration() ||
        seq !== requestSeq ||
        deps.getSession() !== session ||
        deps.getSession().session !== liveSession ||
        deps.getSession().session?.sessionId !== sessionId
      ) {
        return;
      }

      const returned = response?.session;
      if (returned && returned.sessionId === sessionId) {
        if (!Object.isFrozen(liveSession)) {
          Object.assign(liveSession, returned);
        }
      } else if (isApprovalMode(returned?.approvalMode)) {
        if (!Object.isFrozen(liveSession)) {
          liveSession.approvalMode = returned.approvalMode;
        }
      } else if (!Object.isFrozen(liveSession)) {
        liveSession.approvalMode = targetMode;
      }

      const effectiveMode = isApprovalMode(returned?.approvalMode)
        ? returned.approvalMode
        : isApprovalMode(liveSession.approvalMode)
          ? liveSession.approvalMode
          : targetMode;
      if (tightening && MODE_STRICTNESS[effectiveMode] < MODE_STRICTNESS[targetMode]) {
        tightenFailureSeq += 1;
      }
      flashNotice(pc.updated(effectiveMode), "success");
      deps.chrome.sync();
    } catch (err) {
      if (
        deps.isLeaving() ||
        gen !== deps.getGeneration() ||
        seq !== requestSeq ||
        deps.getSession() !== session ||
        deps.getSession().session !== liveSession
      ) {
        return;
      }
      if (tightening) tightenFailureSeq += 1;
      deps.addErrorNotice(err);
    }
  };

  const enqueueCommit = (targetMode: ApprovalMode, gen: number): Promise<void> => {
    pendingWrites += 1;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      pendingWrites -= 1;
    };
    return deps.launch
      .enqueue(async () => {
        try {
          await commitMode(targetMode, gen);
        } finally {
          release();
        }
      })
      .finally(release);
  };

  const openPicker: SettingsChildPicker = async (parentToken) => {
    const screen = deps.getScreen();
    if (!screen || !guardEditable()) return;

    const gen = deps.getGeneration();
    const token = parentToken ?? deps.nextOverlayToken();
    const session = deps.getSession();
    const initialMode = activeApprovalMode(session);

    const picked = await screen.openPicker(
      buildPermissionsPickerOptions(initialMode, session.session === null, deps.locale),
    );
    if (!deps.isOverlayCurrent(gen, token)) return;
    if (!picked) return "cancelled";
    if (hasPendingApproval()) {
      deps.addNotice(deps.copy.notices.approvalInProgress, "warning");
      return;
    }
    if (deps.launch.isBusy()) {
      deps.addNotice(deps.copy.notices.busyCannotRun("/permissions"), "warning");
      return;
    }

    const latestMode = activeApprovalMode(deps.getSession());
    if (pendingWrites === 0 && picked.value === latestMode) {
      deps.addNotice(pc.alreadyCurrent(picked.value), "muted");
      return;
    }

    if (picked.value === "allow-all") {
      const confirmed = await confirmAllowAll(latestMode, gen, token);
      if (!confirmed) return;
    }

    await enqueueCommit(picked.value, gen);
  };

  const handleCommand = async (result: PermissionsCommandResult, gen: number): Promise<void> => {
    if (!result.ok) {
      deps.addNotice(deps.t.error(pc.invalidMode(result.value)), "error");
      return;
    }
    if (result.mode === null) {
      await openPicker();
      return;
    }
    if (gen !== deps.getGeneration() || !guardEditable()) return;

    if (result.mode === "allow-all") {
      const currentMode = activeApprovalMode(deps.getSession());
      if (pendingWrites === 0 && currentMode === "allow-all") {
        deps.addNotice(pc.alreadyCurrent("allow-all"), "muted");
        return;
      }
      const screen = deps.getScreen();
      if (!screen) return;
      const token = deps.nextOverlayToken();
      const confirmed = await confirmAllowAll(currentMode, gen, token);
      if (!confirmed) return;
      await enqueueCommit("allow-all", gen);
      return;
    }

    await enqueueCommit(result.mode, gen);
  };

  return {
    openPicker,
    handleCommand,
    getTightenFailureSeq: () => tightenFailureSeq,
  };
}
