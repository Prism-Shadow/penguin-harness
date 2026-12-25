import { visibleWidth } from "@earendil-works/pi-tui";
import { formatElapsedSeconds } from "../elapsed.js";
import type { ScreenCopy } from "./copy.js";
import {
  RIGHT_GAP_WIDTH,
  alignLeftRight,
  buildWorkspacePathVariants,
  formatCompactTokens,
  formatPermissionMode,
  gutterFor,
  makeChunk,
  measureList,
  splitModelProvider,
  truncateIdentity,
  truncatePlain,
  truncateProse,
  type ChunkPair,
  type FormattedPermission,
  type FormattedUsage,
  type StyledChunk,
} from "./footer-format.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterAgent, FooterFlash, FooterState, ScreenLocale } from "./types.js";

const AGENT_INDENT = "    ";
const AGENT_LABEL_MAX_WIDTH = 24;
const AGENT_MIN_DETAIL_WIDTH = 8;
const WAITING_PREFIX_RE =
  /^(?:waiting approval|awaiting approval|等待审批|待批准)(?:\b|[:：\s(（]|$)/i;
const MIN_BOTH_GUTTERS_COLS = 12;
const SEP_PLAIN = " · ";
const SEP_WIDTH = 3;
const METRIC_SEP_PLAIN = " | ";
const METRIC_SEP_WIDTH = 3;
const MIN_IDENTITY_WIDTH = 12;
const MIN_SHORT_ID_WIDTH = 6;
const MIN_FLASH_WIDTH = 12;
const FLASH_PREFIX_RE = /^\[(?![\d/]+\])[^\]]{1,24}\]\s+(.+)$/;
const COMPACT_CUSTOM_PERM: Readonly<Record<string, string>> = {
  "server default": "default",
  服务端默认: "默认",
};
const TASKS_CMD = "/tasks";
const PERMISSIONS_CMD = "/permissions";

export interface FooterContext {
  readonly interruptible?: boolean;
  readonly hasToolOutput?: boolean;
  readonly toolsExpanded?: boolean;
}

export type FooterHintMode = "idle" | "busy" | "approval" | "overlay" | "exit-confirm";

type IdentityKey = "model" | "path" | "title" | "branch";
type ControlSlot = "perm" | "waiting" | "remote" | "status";
type ShortHeaderSlot = "id" | "path" | "branch" | "perm" | "waiting" | "remote" | "status";
type CompactSlot =
  "id" | "perm" | "waiting" | "remote" | "status" | "agents" | "cost" | "ctx" | "tokens" | "tps";
type SlotStep<K extends string> = readonly (readonly [K, StyledChunk | undefined])[];

const CONTROL_ORDER: readonly ControlSlot[] = ["perm", "waiting", "remote", "status"];
const SHORT_HEADER_ORDER: readonly ShortHeaderSlot[] = [
  "id",
  "path",
  "branch",
  "perm",
  "waiting",
  "remote",
  "status",
];
const COMPACT_SIGNAL_ORDER: readonly CompactSlot[] = [
  "id",
  "perm",
  "waiting",
  "remote",
  "status",
  "agents",
];
const COMPACT_METRIC_ORDER: readonly CompactSlot[] = ["cost", "ctx", "tokens", "tps"];

const STRINGS = {
  en: {
    commands: "/ commands",
    model: "Ctrl+L model",
    interrupt: "Esc interrupt",
    interruptCompact: "Esc",
    queue: "Alt+Enter queue",
    expandTools: "Ctrl+O expand",
    collapseTools: "Ctrl+O collapse",
    agentsLead: (n: number) => (n === 1 ? "1 running agent" : `${n} running agents`),
    agentsCompact: (n: number) => (n === 1 ? "1 agent" : `${n} agents`),
    awaitingApproval: "awaiting approval",
    awaitingApprovalWith: (detail: string) => `awaiting approval: ${detail}`,
    waitingCount: (n: number) => `${n} awaiting approval`,
    waitingCompact: (n: number) => `${n} waiting`,
    toolsCount: (n: number) => (n === 1 ? "1 tool" : `${n} tools`),
  },
  zh: {
    commands: "/ 命令",
    model: "Ctrl+L 模型",
    interrupt: "Esc 中断",
    interruptCompact: "Esc",
    queue: "Alt+Enter 续发",
    expandTools: "Ctrl+O 展开",
    collapseTools: "Ctrl+O 折叠",
    agentsLead: (n: number) => `${n} 个运行中代理`,
    agentsCompact: (n: number) => `${n} 个代理`,
    awaitingApproval: "待批准",
    awaitingApprovalWith: (detail: string) => `待批准：${detail}`,
    waitingCount: (n: number) => `${n} 待批准`,
    waitingCompact: (n: number) => `${n} 待批`,
    toolsCount: (n: number) => `${n} 次工具`,
  },
} as const;

type FooterStrings = (typeof STRINGS)[ScreenLocale];

export interface ExtractedIdentity {
  readonly base: string;
  readonly effort: string;
  readonly provider: string;
  readonly hasActiveModel: boolean;
}

export function extractIdentity(state: FooterState | null): ExtractedIdentity {
  const rawModel = state?.model ? sanitizeSingleLine(state.model) : "";
  const parts = rawModel ? splitModelProvider(rawModel) : null;
  return {
    base: parts?.id || (state?.agent ? sanitizeSingleLine(state.agent) : ""),
    effort: rawModel && state?.thinkingLevel ? sanitizeSingleLine(state.thinkingLevel) : "",
    provider: parts?.provider ? ` ${parts.provider}` : "",
    hasActiveModel: rawModel.length > 0,
  };
}

function activeAgentsOf(state: FooterState | null): readonly FooterAgent[] {
  return (state?.agents ?? []).filter((a) => sanitizeSingleLine(a.label).length > 0);
}

function extractSignals(
  state: FooterState | null,
  copy: ScreenCopy,
  theme: ScreenTheme,
): {
  readonly perm?: FormattedPermission | undefined;
  readonly waiting?: ChunkPair | undefined;
  readonly remote?: StyledChunk | undefined;
  readonly status?: StyledChunk | undefined;
} {
  const statusClean = state?.statusText ? sanitizeSingleLine(state.statusText) : "";
  const waitingCount = activeAgentsOf(state).filter((a) => a.waiting === true).length;
  const s = STRINGS[copy.locale];
  const waiting =
    waitingCount > 0
      ? {
          full: makeChunk(s.waitingCount(waitingCount), theme.footer.agentWaiting),
          compact: makeChunk(s.waitingCompact(waitingCount), theme.footer.agentWaiting),
        }
      : undefined;
  const rawPerm = formatPermissionMode(state?.approvalMode, copy.locale, theme);
  const compactCustom =
    rawPerm && rawPerm.full.plain === rawPerm.compact.plain
      ? COMPACT_CUSTOM_PERM[rawPerm.compact.plain.toLowerCase()]
      : undefined;
  const perm: FormattedPermission | undefined =
    rawPerm && compactCustom
      ? { ...rawPerm, compact: makeChunk(compactCustom, rawPerm.style) }
      : rawPerm;
  return {
    perm,
    waiting,
    remote: state?.remote === true ? makeChunk(copy.footerRemote, theme.accent) : undefined,
    status: statusClean ? makeChunk(statusClean, theme.accent) : undefined,
  };
}

function sanitizeFlash(
  flash: FooterFlash | null,
  hintMode: FooterHintMode,
): { readonly text: string; readonly tone: NonNullable<FooterFlash["tone"]> } | null {
  if (!flash || (hintMode !== "idle" && hintMode !== "busy")) return null;
  const text = sanitizeSingleLine(flash.text).trim();
  if (!text) return null;
  return { text, tone: flash.tone ?? "success" };
}

function formatFlashText(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (visibleWidth(text) <= maxWidth) return text;
  const match = FLASH_PREFIX_RE.exec(text);
  if (match) {
    const body = match[1]!.trim();
    if (visibleWidth(body) >= MIN_FLASH_WIDTH) {
      return visibleWidth(body) <= maxWidth ? body : truncatePlain(body, maxWidth);
    }
  }
  return truncatePlain(text, maxWidth);
}

function planFlashRight(
  flash: { readonly text: string; readonly tone: NonNullable<FooterFlash["tone"]> },
  busyInterrupt: boolean,
  maxWidth: number,
  copy: ScreenCopy,
  theme: ScreenTheme,
): { readonly escChunk: StyledChunk | null; readonly reserveWidth: number } {
  if (maxWidth <= 0) return { escChunk: null, reserveWidth: 0 };
  const flashRawW = visibleWidth(flash.text);
  if (!busyInterrupt) {
    return { escChunk: null, reserveWidth: Math.min(flashRawW, maxWidth) };
  }
  const s = STRINGS[copy.locale];
  const escFull = makeChunk(s.interrupt, theme.footer.hint);
  if (flashRawW + SEP_WIDTH + escFull.width <= maxWidth) {
    return { escChunk: escFull, reserveWidth: flashRawW + SEP_WIDTH + escFull.width };
  }
  const escCompact = makeChunk(s.interruptCompact, theme.footer.hint);
  if (escCompact.width <= maxWidth) {
    return {
      escChunk: escCompact,
      reserveWidth: Math.min(flashRawW + SEP_WIDTH + escCompact.width, maxWidth),
    };
  }
  return { escChunk: null, reserveWidth: Math.min(flashRawW, maxWidth) };
}

function renderFlashRight(
  flash: { readonly text: string; readonly tone: NonNullable<FooterFlash["tone"]> },
  busyInterrupt: boolean,
  maxWidth: number,
  copy: ScreenCopy,
  sep: string,
  theme: ScreenTheme,
): { readonly styled: string; readonly width: number } | null {
  if (maxWidth <= 0) return null;
  const { escChunk } = planFlashRight(flash, busyInterrupt, maxWidth, copy, theme);
  const flashBudget = escChunk ? maxWidth - SEP_WIDTH - escChunk.width : maxWidth;
  const flashText = flashBudget >= 2 || !escChunk ? formatFlashText(flash.text, flashBudget) : "";
  const flashChunk = flashText ? makeChunk(flashText, (t) => theme.tone(flash.tone, t)) : null;
  if (flashChunk && escChunk) {
    return {
      styled: `${flashChunk.styled}${sep}${escChunk.styled}`,
      width: flashChunk.width + SEP_WIDTH + escChunk.width,
    };
  }
  if (flashChunk) return { styled: flashChunk.styled, width: flashChunk.width };
  if (escChunk) return { styled: escChunk.styled, width: escChunk.width };
  return null;
}

function collectSlots<K extends string>(
  slots: Partial<Record<K, StyledChunk>>,
  order: readonly K[],
): StyledChunk[] {
  const out: StyledChunk[] = [];
  for (const key of order) {
    const chunk = slots[key];
    if (chunk && chunk.width > 0) out.push(chunk);
  }
  return out;
}

function applySteps<K extends string>(
  slots: Partial<Record<K, StyledChunk>>,
  measure: (cur: Partial<Record<K, StyledChunk>>) => number,
  maxWidth: number,
  steps: readonly SlotStep<K>[],
): void {
  for (const step of steps) {
    if (step.every(([, chunk]) => !chunk || chunk.width === 0)) continue;
    const prev = step.map(([k]) => [k, slots[k]] as const);
    for (const [k, chunk] of step) {
      if (chunk && chunk.width > 0) slots[k] = chunk;
    }
    if (measure(slots) > maxWidth) {
      for (const [k, old] of prev) slots[k] = old;
    }
  }
}

function formatCluster<K extends string>(
  slots: Partial<Record<K, StyledChunk>>,
  signalOrder: readonly K[],
  metricOrder: readonly K[],
  sepStyled: string,
  metricSepStyled: string,
): { readonly styled: string; readonly width: number } {
  const signals = collectSlots(slots, signalOrder);
  const metrics = collectSlots(slots, metricOrder);
  const sigW = measureList(signals, SEP_WIDTH);
  const metW = measureList(metrics, METRIC_SEP_WIDTH);
  const width = sigW > 0 && metW > 0 ? sigW + SEP_WIDTH + metW : sigW + metW;
  const sigS = signals.map((c) => c.styled).join(sepStyled);
  const metS = metrics.map((c) => c.styled).join(metricSepStyled);
  return {
    styled: signals.length > 0 && metrics.length > 0 ? `${sigS}${sepStyled}${metS}` : sigS || metS,
    width,
  };
}

function primaryRightHintWidth(
  hintMode: FooterHintMode,
  context: FooterContext,
  copy: ScreenCopy,
): number {
  if (hintMode === "busy") {
    if (context.interruptible !== false) {
      return visibleWidth(STRINGS[copy.locale].interrupt);
    }
    return visibleWidth(copy.footerHintsBusy);
  }
  if (hintMode === "idle") return visibleWidth(copy.footerHintsIdle);
  return 0;
}

/**
 * Builds right-aligned contextual shortcut hints for Row 2 (and short merged Row 1).
 * While busy and interruptible, `Esc interrupt` takes highest priority so users always
 * keep an immediate intervention affordance even on tight screens.
 */
export function buildHintChunks(
  hintMode: FooterHintMode,
  context: FooterContext,
  copy: ScreenCopy,
  theme: ScreenTheme,
  maxWidth: number,
): { readonly styled: string; readonly width: number } | null {
  if (maxWidth <= 0 || (hintMode !== "idle" && hintMode !== "busy")) return null;
  const s = STRINGS[copy.locale];
  const hint = theme.footer.hint;
  const sep = theme.footer.separator(SEP_PLAIN);
  const toolToggle = context.hasToolOutput
    ? makeChunk(context.toolsExpanded ? s.collapseTools : s.expandTools, hint)
    : null;

  if (hintMode === "busy") {
    const helpAnchor = makeChunk(copy.footerHintsBusy, hint);
    const interruptFull = context.interruptible !== false ? makeChunk(s.interrupt, hint) : null;
    const interruptCompact =
      context.interruptible !== false ? makeChunk(s.interruptCompact, hint) : null;
    const interrupt =
      interruptFull && interruptFull.width <= maxWidth
        ? interruptFull
        : interruptCompact && interruptCompact.width <= maxWidth
          ? interruptCompact
          : null;
    const primary = interrupt ?? (helpAnchor.width <= maxWidth ? helpAnchor : null);
    if (!primary || primary.width === 0) return null;

    const chosen: Array<{ readonly order: number; readonly chunk: StyledChunk }> = [
      { order: interrupt ? 0 : 99, chunk: primary },
    ];
    let usedWidth = primary.width;
    const ranked: Array<{ readonly order: number; readonly chunk: StyledChunk }> = [
      ...(interrupt && helpAnchor.width > 0 ? [{ order: 99, chunk: helpAnchor }] : []),
      { order: 1, chunk: makeChunk(s.queue, hint) },
      ...(toolToggle ? [{ order: 2, chunk: toolToggle }] : []),
    ];
    for (const item of ranked) {
      if (usedWidth + SEP_WIDTH + item.chunk.width <= maxWidth) {
        chosen.push(item);
        usedWidth += SEP_WIDTH + item.chunk.width;
      }
    }
    chosen.sort((a, b) => a.order - b.order);
    return {
      styled: chosen.map((i) => i.chunk.styled).join(sep),
      width: usedWidth,
    };
  }

  const anchor = makeChunk(copy.footerHintsIdle, hint);
  if (anchor.width === 0 || anchor.width > maxWidth) return null;

  const ranked: Array<{ readonly order: number; readonly chunk: StyledChunk }> = [
    { order: 2, chunk: makeChunk(s.commands, hint) },
    ...(toolToggle ? [{ order: 1, chunk: toolToggle }] : []),
    { order: 0, chunk: makeChunk(s.model, hint) },
    { order: 3, chunk: makeChunk(PERMISSIONS_CMD, hint) },
  ];

  const chosen = [{ order: 99, chunk: anchor }];
  let usedWidth = anchor.width;
  for (const item of ranked) {
    if (usedWidth + SEP_WIDTH + item.chunk.width <= maxWidth) {
      chosen.push(item);
      usedWidth += SEP_WIDTH + item.chunk.width;
    }
  }
  chosen.sort((a, b) => a.order - b.order);
  return {
    styled: chosen.map((i) => i.chunk.styled).join(sep),
    width: usedWidth,
  };
}

/**
 * Renders Row 1 (Identity): left = model (gold) · workspace path (green);
 * right = title (peach) · git branch (lavender). Prioritizes model & path on narrow widths.
 */
export function renderIdentityRow(
  state: FooterState | null,
  safeWidth: number,
  theme: ScreenTheme,
): string {
  if (!state) return "";

  const { prefix, innerWidth } = gutterFor(safeWidth);
  const sep = theme.footer.separator(SEP_PLAIN);
  const id = extractIdentity(state);
  const pathVariants = state.workspace
    ? buildWorkspacePathVariants(state.workspace)
    : state.remote === true && state.connection
      ? [sanitizeSingleLine(state.connection)].filter(Boolean)
      : [];
  const titleText = state.title ? sanitizeSingleLine(state.title) : "";
  const branchText = state.branch ? sanitizeSingleLine(state.branch) : "";

  const kept: IdentityKey[] = [];
  if (id.base) kept.push("model");
  if (pathVariants.length > 0) kept.push("path");
  if (titleText) kept.push("title");
  if (branchText) kept.push("branch");
  if (kept.length === 0) return "";

  const compactPath = pathVariants.at(-1) ?? "";
  const preferredPath =
    pathVariants.length >= 2 && pathVariants.at(-2)!.includes("…")
      ? pathVariants.at(-2)!
      : compactPath;

  const buildModelChunk = (budget: number, includeProvider: boolean): StyledChunk => {
    const basePlain = id.effort ? `${id.base} ${id.effort}` : id.base;
    if (includeProvider && id.provider) {
      const fullPlain = `${basePlain}${id.provider}`;
      if (visibleWidth(fullPlain) <= budget) {
        return {
          plain: fullPlain,
          styled: `${theme.footer.model(basePlain)}${theme.footer.provider(id.provider)}`,
          width: visibleWidth(fullPlain),
        };
      }
    }
    if (visibleWidth(basePlain) <= budget) return makeChunk(basePlain, theme.footer.model);
    if (id.effort) {
      const room = budget - visibleWidth(id.effort) - 1;
      if (room >= 8) {
        const combined = `${truncateIdentity(id.base, room)} ${id.effort}`;
        if (visibleWidth(combined) <= budget) return makeChunk(combined, theme.footer.model);
      }
    }
    return makeChunk(truncateIdentity(id.base, budget), theme.footer.model);
  };

  const fullW: Record<IdentityKey, number> = {
    model: id.base ? visibleWidth(id.effort ? `${id.base} ${id.effort}` : id.base) : 0,
    path: visibleWidth(preferredPath),
    title: visibleWidth(titleText),
    branch: visibleWidth(branchText),
  };
  const floorW: Record<IdentityKey, number> = {
    model: Math.min(fullW.model, 20),
    path: Math.min(visibleWidth(preferredPath), 12),
    branch: Math.min(fullW.branch, 12),
    title: Math.min(fullW.title, 10),
  };

  const layoutOverhead = (keys: readonly IdentityKey[]): number => {
    const lCount = (keys.includes("model") ? 1 : 0) + (keys.includes("path") ? 1 : 0);
    const rCount = (keys.includes("title") ? 1 : 0) + (keys.includes("branch") ? 1 : 0);
    return (
      Math.max(0, lCount - 1) * SEP_WIDTH +
      Math.max(0, rCount - 1) * SEP_WIDTH +
      (lCount > 0 && rCount > 0 ? RIGHT_GAP_WIDTH : 0)
    );
  };
  const minNeeded = (keys: readonly IdentityKey[]): number =>
    layoutOverhead(keys) + keys.reduce((sum, k) => sum + floorW[k], 0);
  // Narrow screens prioritize model and path: drop title first, then branch, then path.
  for (const dropKey of ["title", "branch", "path"] as const) {
    if (minNeeded(kept) <= innerWidth) break;
    const idx = kept.indexOf(dropKey);
    if (idx !== -1 && kept.length > 1) kept.splice(idx, 1);
  }

  const budgets: Record<IdentityKey, number> = { model: 0, path: 0, title: 0, branch: 0 };
  let chosenPath = preferredPath;
  let includeProvider = false;

  if (kept.length === 1) {
    budgets[kept[0]!] = innerWidth;
    includeProvider = true;
    chosenPath =
      pathVariants.find((v) => visibleWidth(v) <= innerWidth) ??
      truncatePlain(compactPath, innerWidth);
  } else {
    const contentBudget = Math.max(1, innerWidth - layoutOverhead(kept));
    let surplus = contentBudget;
    for (const k of kept) {
      budgets[k] = floorW[k];
      surplus -= floorW[k];
    }
    surplus = Math.max(0, surplus);

    const grant = (key: IdentityKey, cap: number): void => {
      if (surplus <= 0 || !kept.includes(key)) return;
      const give = Math.min(Math.max(0, Math.min(fullW[key], cap) - budgets[key]), surplus);
      budgets[key] += give;
      surplus -= give;
    };
    grant("model", Math.max(24, Math.floor(contentBudget * 0.42)));
    grant("path", Math.max(16, fullW.path));
    grant("branch", Math.max(20, Math.floor(contentBudget * 0.32)));
    grant("title", fullW.title);
    for (const k of ["model", "path", "branch", "title"] as const) grant(k, fullW[k]);

    if (kept.includes("path") && pathVariants.length > 0) {
      const upgraded = pathVariants.find((v) => visibleWidth(v) <= budgets.path + surplus);
      if (upgraded) {
        chosenPath = upgraded;
        const extra = Math.max(0, visibleWidth(upgraded) - budgets.path);
        budgets.path += extra;
        surplus = Math.max(0, surplus - extra);
      } else if (visibleWidth(chosenPath) > budgets.path) {
        chosenPath =
          pathVariants.find((v) => visibleWidth(v) <= budgets.path) ??
          truncatePlain(compactPath, budgets.path);
      }
    }

    if (kept.includes("model") && id.provider && budgets.model >= fullW.model) {
      const pw = visibleWidth(id.provider);
      if (surplus >= pw) {
        includeProvider = true;
        budgets.model += pw;
      }
    }
  }

  const renderKey = (k: IdentityKey): StyledChunk =>
    k === "model"
      ? buildModelChunk(budgets.model, includeProvider)
      : k === "path"
        ? makeChunk(truncatePlain(chosenPath, budgets.path), theme.footer.path)
        : k === "title"
          ? makeChunk(truncateProse(titleText, budgets.title), theme.footer.title)
          : makeChunk(truncateIdentity(branchText, budgets.branch), theme.footer.branch);

  const leftChunks = kept
    .filter((k) => k === "model" || k === "path")
    .map(renderKey)
    .filter((c) => c.width > 0);
  const rightChunks = kept
    .filter((k) => k === "title" || k === "branch")
    .map(renderKey)
    .filter((c) => c.width > 0);
  return alignLeftRight(
    prefix,
    innerWidth,
    leftChunks.map((c) => c.styled).join(sep),
    measureList(leftChunks, SEP_WIDTH),
    rightChunks.map((c) => c.styled).join(sep),
    measureList(rightChunks, SEP_WIDTH),
  );
}

/**
 * Renders Row 2 (Controls): left = permission mode, pending approvals, remote, status;
 * right = contextual shortcuts (with `Esc interrupt` prioritized while busy) OR transient
 * flash temporarily replacing ONLY the right-side shortcuts while preserving left signals.
 */
export function renderControlsRow(
  state: FooterState | null,
  hintMode: FooterHintMode,
  context: FooterContext,
  flash: FooterFlash | null,
  safeWidth: number,
  copy: ScreenCopy,
  theme: ScreenTheme,
): string {
  const { prefix, innerWidth } = gutterFor(safeWidth);
  const sep = theme.footer.separator(SEP_PLAIN);
  const { perm, waiting, remote, status } = extractSignals(state, copy, theme);
  const permCompact =
    perm && perm.compact.width > innerWidth
      ? makeChunk(truncateIdentity(perm.compact.plain, innerWidth), perm.style)
      : perm?.compact;
  const waitingCompact =
    waiting && waiting.compact.width > innerWidth
      ? makeChunk(truncatePlain(waiting.compact.plain, innerWidth), theme.footer.agentWaiting)
      : waiting?.compact;

  const activeFlash = sanitizeFlash(flash, hintMode);
  const busyInterrupt = hintMode === "busy" && context.interruptible !== false;
  const measureLeft = (cur: Partial<Record<ControlSlot, StyledChunk>>): number =>
    measureList(collectSlots(cur, CONTROL_ORDER), SEP_WIDTH);
  const slots: Partial<Record<ControlSlot, StyledChunk>> = {};

  if (activeFlash) {
    // Permission, pending approvals, and remote stay visible alongside any transient flash.
    applySteps(slots, measureLeft, innerWidth, [
      [["perm", permCompact]],
      [["waiting", waitingCompact]],
      [["remote", remote]],
    ]);
    const protectedW = measureLeft(slots);
    const maxRightBudget = protectedW > 0 ? innerWidth - protectedW - RIGHT_GAP_WIDTH : innerWidth;
    const plan = planFlashRight(activeFlash, busyInterrupt, maxRightBudget, copy, theme);
    const leftBudget =
      plan.reserveWidth > 0
        ? Math.max(protectedW, innerWidth - plan.reserveWidth - RIGHT_GAP_WIDTH)
        : protectedW;

    if (leftBudget > protectedW) {
      applySteps(slots, measureLeft, leftBudget, [
        [["waiting", waiting?.full]],
        [["perm", perm?.full]],
        [["status", status]],
      ]);
    }

    const leftList = collectSlots(slots, CONTROL_ORDER);
    const leftW = measureList(leftList, SEP_WIDTH);
    const rightBudget = leftW > 0 ? innerWidth - leftW - RIGHT_GAP_WIDTH : innerWidth;
    const right = renderFlashRight(activeFlash, busyInterrupt, rightBudget, copy, sep, theme);
    return alignLeftRight(
      prefix,
      innerWidth,
      leftList.map((c) => c.styled).join(sep),
      leftW,
      right?.styled ?? "",
      right?.width ?? 0,
    );
  }

  // Reserve room for the primary right-side shortcut (Esc interrupt while busy, F1 help while idle).
  const rightMinW = primaryRightHintWidth(hintMode, context, copy);
  const baseSteps: SlotStep<ControlSlot>[] = [
    [["perm", permCompact]],
    [["waiting", waitingCompact]],
    [["remote", remote]],
  ];
  applySteps(slots, measureLeft, innerWidth, baseSteps);
  const minLeftW = measureLeft(slots);
  const gapForRight = minLeftW > 0 ? RIGHT_GAP_WIDTH : 0;
  const escCompactW = busyInterrupt ? visibleWidth(STRINGS[copy.locale].interruptCompact) : 0;
  const reserveRight =
    rightMinW > 0 && minLeftW + gapForRight + rightMinW <= innerWidth
      ? gapForRight + rightMinW
      : escCompactW > 0 && minLeftW + gapForRight + escCompactW <= innerWidth
        ? gapForRight + escCompactW
        : 0;
  const leftBudget = Math.max(minLeftW, innerWidth - reserveRight);

  applySteps(slots, measureLeft, leftBudget, [
    [["waiting", waiting?.full]],
    [["perm", perm?.full]],
    [["status", status]],
  ]);

  const leftList = collectSlots(slots, CONTROL_ORDER);
  const leftW = measureList(leftList, SEP_WIDTH);
  const hintBudget = leftW > 0 ? innerWidth - leftW - RIGHT_GAP_WIDTH : innerWidth;
  const hints = buildHintChunks(hintMode, context, copy, theme, hintBudget);
  if (leftW === 0 && !hints) return "";
  return alignLeftRight(
    prefix,
    innerWidth,
    leftList.map((c) => c.styled).join(sep),
    leftW,
    hints?.styled ?? "",
    hints?.width ?? 0,
  );
}

/**
 * Renders the merged Row 1 for short terminals (`<= 20` rows): combines identity (model,
 * optional path/branch) with permission, waiting approval, and right-side shortcuts or flash,
 * leaving Row 2 dedicated solely to the global telemetry stats bar.
 */
export function renderShortHeaderRow(
  state: FooterState | null,
  hintMode: FooterHintMode,
  context: FooterContext,
  flash: FooterFlash | null,
  safeWidth: number,
  copy: ScreenCopy,
  theme: ScreenTheme,
): string {
  const { prefix, innerWidth } = gutterFor(safeWidth);
  const sep = theme.footer.separator(SEP_PLAIN);
  const id = extractIdentity(state);
  const { perm, waiting, remote, status } = extractSignals(state, copy, theme);
  const activeFlash = sanitizeFlash(flash, hintMode);

  const pathVariants = state?.workspace
    ? buildWorkspacePathVariants(state.workspace)
    : state?.remote === true && state.connection
      ? [sanitizeSingleLine(state.connection)].filter(Boolean)
      : [];
  const compactPath = pathVariants.at(-1) ?? "";
  const preferredPath =
    pathVariants.length >= 2 && pathVariants.at(-2)!.includes("…")
      ? pathVariants.at(-2)!
      : compactPath;
  const branchText = state?.branch ? sanitizeSingleLine(state.branch) : "";

  const permCompact =
    perm && perm.compact.width > innerWidth
      ? makeChunk(truncateIdentity(perm.compact.plain, innerWidth), perm.style)
      : perm?.compact;
  const waitingCompact =
    waiting && waiting.compact.width > innerWidth
      ? makeChunk(truncatePlain(waiting.compact.plain, innerWidth), theme.footer.agentWaiting)
      : waiting?.compact;

  const busyInterrupt = hintMode === "busy" && context.interruptible !== false;
  const escCompactW = busyInterrupt ? visibleWidth(STRINGS[copy.locale].interruptCompact) : 0;
  const busyBaseHintW = busyInterrupt
    ? visibleWidth(STRINGS[copy.locale].interrupt) +
      (innerWidth >= 60 ? SEP_WIDTH + visibleWidth(copy.footerHintsBusy) : 0)
    : primaryRightHintWidth(hintMode, context, copy);
  const flashReserveFloor = MIN_FLASH_WIDTH + (busyInterrupt ? SEP_WIDTH + escCompactW : 0);
  const rightTargetW = activeFlash
    ? Math.min(
        visibleWidth(activeFlash.text) + (busyInterrupt ? SEP_WIDTH + escCompactW : 0),
        Math.max(flashReserveFloor, Math.floor(innerWidth * 0.4)),
      )
    : busyBaseHintW;

  // Budget model id so permission, waiting approval, remote, and primary right interrupt/hint stay visible.
  let idChunk: StyledChunk | undefined;
  let idTruncated = false;
  if (id.base) {
    let reserved = 0;
    for (const sig of [permCompact, waitingCompact, remote]) {
      if (sig && innerWidth - (reserved + SEP_WIDTH + sig.width) >= MIN_IDENTITY_WIDTH) {
        reserved += SEP_WIDTH + sig.width;
      }
    }
    if (
      rightTargetW > 0 &&
      innerWidth - (reserved + RIGHT_GAP_WIDTH + rightTargetW) >= MIN_IDENTITY_WIDTH
    ) {
      reserved += RIGHT_GAP_WIDTH + rightTargetW;
    }
    const modelBudget = Math.max(1, innerWidth - reserved);
    const modelText =
      visibleWidth(id.base) > modelBudget
        ? ((idTruncated = true), truncateIdentity(id.base, modelBudget))
        : id.base;
    idChunk = makeChunk(modelText, theme.footer.model);
  }

  const measureLeft = (cur: Partial<Record<ShortHeaderSlot, StyledChunk>>): number =>
    measureList(collectSlots(cur, SHORT_HEADER_ORDER), SEP_WIDTH);
  const slots: Partial<Record<ShortHeaderSlot, StyledChunk>> = {};
  const pathCompactChunk = compactPath ? makeChunk(compactPath, theme.footer.path) : undefined;
  const pathPrefChunk = preferredPath ? makeChunk(preferredPath, theme.footer.path) : undefined;
  const branchChunk = branchText
    ? makeChunk(truncateIdentity(branchText, 24), theme.footer.branch)
    : undefined;
  const idWithEffort =
    !idTruncated && id.base && id.effort
      ? makeChunk(`${id.base} ${id.effort}`, theme.footer.model)
      : undefined;

  if (activeFlash) {
    applySteps(slots, measureLeft, innerWidth, [
      [["perm", permCompact]],
      [["waiting", waitingCompact]],
      [["remote", remote]],
    ]);
    const protectedW = measureLeft(slots);
    const maxRightBudget = protectedW > 0 ? innerWidth - protectedW - RIGHT_GAP_WIDTH : innerWidth;
    const plan = planFlashRight(activeFlash, busyInterrupt, maxRightBudget, copy, theme);
    const leftBudget =
      plan.reserveWidth > 0
        ? Math.max(protectedW, innerWidth - plan.reserveWidth - RIGHT_GAP_WIDTH)
        : protectedW;
    const minRightForId =
      Math.min(visibleWidth(activeFlash.text), MIN_FLASH_WIDTH) +
      (busyInterrupt ? SEP_WIDTH + escCompactW : 0);
    const idCap = Math.max(leftBudget, innerWidth - minRightForId - RIGHT_GAP_WIDTH);
    applySteps(slots, measureLeft, idCap, [[["id", idChunk]]]);
    applySteps(slots, measureLeft, leftBudget, [
      [["waiting", waiting?.full]],
      [["path", pathCompactChunk]],
      [["perm", perm?.full]],
      [["status", status]],
      [["id", idWithEffort]],
      [["path", pathPrefChunk]],
      [["branch", branchChunk]],
    ]);

    const leftList = collectSlots(slots, SHORT_HEADER_ORDER);
    const leftW = measureList(leftList, SEP_WIDTH);
    const rightBudget = leftW > 0 ? innerWidth - leftW - RIGHT_GAP_WIDTH : innerWidth;
    const right = renderFlashRight(activeFlash, busyInterrupt, rightBudget, copy, sep, theme);
    return alignLeftRight(
      prefix,
      innerWidth,
      leftList.map((c) => c.styled).join(sep),
      leftW,
      right?.styled ?? "",
      right?.width ?? 0,
    );
  }

  applySteps(slots, measureLeft, innerWidth, [
    [["perm", permCompact]],
    [["waiting", waitingCompact]],
    [["remote", remote]],
  ]);

  const minLeftW = measureLeft(slots);
  const gapForRight = minLeftW > 0 ? RIGHT_GAP_WIDTH : 0;
  const primaryW = primaryRightHintWidth(hintMode, context, copy);
  const reserveRight =
    rightTargetW > 0 && minLeftW + gapForRight + rightTargetW <= innerWidth
      ? gapForRight + rightTargetW
      : primaryW > 0 && minLeftW + gapForRight + primaryW <= innerWidth
        ? gapForRight + primaryW
        : escCompactW > 0 && minLeftW + gapForRight + escCompactW <= innerWidth
          ? gapForRight + escCompactW
          : 0;
  const leftBudget = Math.max(minLeftW, innerWidth - reserveRight);

  let fittedId = idChunk;
  if (id.base) {
    const idAvail = minLeftW > 0 ? leftBudget - minLeftW - SEP_WIDTH : leftBudget;
    if (fittedId && fittedId.width > idAvail) {
      fittedId =
        idAvail >= MIN_SHORT_ID_WIDTH
          ? ((idTruncated = true),
            makeChunk(truncateIdentity(id.base, idAvail), theme.footer.model))
          : undefined;
    }
  }
  const fittedIdWithEffort =
    !idTruncated && id.base && id.effort
      ? makeChunk(`${id.base} ${id.effort}`, theme.footer.model)
      : undefined;

  applySteps(slots, measureLeft, leftBudget, [
    [["id", fittedId]],
    [["waiting", waiting?.full]],
    [["path", pathCompactChunk]],
    [["perm", perm?.full]],
    [["status", status]],
    [["id", fittedIdWithEffort]],
    [["path", pathPrefChunk]],
    [["branch", branchChunk]],
  ]);

  const leftList = collectSlots(slots, SHORT_HEADER_ORDER);
  const leftW = measureList(leftList, SEP_WIDTH);
  const rightBudget = leftW > 0 ? innerWidth - leftW - RIGHT_GAP_WIDTH : innerWidth;

  const hints = buildHintChunks(hintMode, context, copy, theme, rightBudget);
  if (leftW === 0 && !hints) return "";
  return alignLeftRight(
    prefix,
    innerWidth,
    leftList.map((c) => c.styled).join(sep),
    leftW,
    hints?.styled ?? "",
    hints?.width ?? 0,
  );
}

/**
 * Renders the single-line compact footer used for `< 16` terminal rows, overlays, and approvals.
 * When a transient flash is active in compact idle/busy mode, replaces only the right-side
 * shortcut while preserving left identity, permission, waiting approval, and primary metric.
 */
export function renderCompactRow(
  state: FooterState | null,
  hintMode: FooterHintMode,
  context: FooterContext,
  flash: FooterFlash | null,
  includeHelp: boolean,
  safeWidth: number,
  copy: ScreenCopy,
  theme: ScreenTheme,
  usage: FormattedUsage,
): string {
  const { prefix, innerWidth } = gutterFor(safeWidth);
  const sep = theme.footer.separator(SEP_PLAIN);
  const metricSep = theme.footer.separator(METRIC_SEP_PLAIN);
  const id = extractIdentity(state);
  const { perm, waiting, remote, status } = extractSignals(state, copy, theme);
  const activeFlash = sanitizeFlash(flash, hintMode);

  const activeAgents = activeAgentsOf(state);
  const showAgents = activeAgents.length > 0 && (hintMode === "idle" || hintMode === "busy");
  const agentCompact = showAgents
    ? makeChunk(
        STRINGS[copy.locale].agentsCompact(activeAgents.length),
        activeAgents.some((a) => a.waiting) ? theme.footer.agentWaiting : theme.footer.agentHeader,
      )
    : undefined;
  const agentWithTasks = agentCompact
    ? {
        plain: `${agentCompact.plain}${SEP_PLAIN}${TASKS_CMD}`,
        styled: `${agentCompact.styled}${sep}${theme.footer.hint(TASKS_CMD)}`,
        width: agentCompact.width + SEP_WIDTH + visibleWidth(TASKS_CMD),
      }
    : undefined;

  const rightHintFor = (avail: number): StyledChunk | null => {
    if (!includeHelp || avail <= 0) return null;
    if (hintMode === "busy") {
      const busyHints = buildHintChunks("busy", context, copy, theme, avail);
      return busyHints ? { plain: "", styled: busyHints.styled, width: busyHints.width } : null;
    }
    const helpPlain =
      hintMode === "idle"
        ? copy.footerHintsIdle
        : hintMode === "overlay"
          ? copy.footerHintsBusy
          : "";
    if (!helpPlain) return null;
    const chunk = makeChunk(helpPlain, theme.footer.hint);
    return chunk.width > 0 && chunk.width <= avail ? chunk : null;
  };

  const busyInterrupt = hintMode === "busy" && context.interruptible !== false;
  const escCompactW = busyInterrupt ? visibleWidth(STRINGS[copy.locale].interruptCompact) : 0;
  let identityTruncated = false;
  let idChunk: StyledChunk | undefined;
  if (id.base) {
    let reserved = 0;
    for (const sig of [
      perm?.compact,
      waiting?.compact,
      remote,
      agentCompact,
      usage.context?.compact,
    ]) {
      if (sig && innerWidth - (reserved + SEP_WIDTH + sig.width) >= MIN_IDENTITY_WIDTH) {
        reserved += SEP_WIDTH + sig.width;
      }
    }
    if (
      includeHelp &&
      busyInterrupt &&
      innerWidth - (reserved + RIGHT_GAP_WIDTH + escCompactW) >= MIN_IDENTITY_WIDTH
    ) {
      reserved += RIGHT_GAP_WIDTH + escCompactW;
    }
    const budget = Math.max(1, innerWidth - reserved);
    const idText =
      visibleWidth(id.base) > budget
        ? ((identityTruncated = true), truncateIdentity(id.base, budget))
        : id.base;
    idChunk = makeChunk(idText, theme.footer.model);
  }

  const slots: Partial<Record<CompactSlot, StyledChunk>> = {};
  const measure = (cur: Partial<Record<CompactSlot, StyledChunk>>): number =>
    formatCluster(cur, COMPACT_SIGNAL_ORDER, COMPACT_METRIC_ORDER, sep, metricSep).width;

  const primaryMetric: SlotStep<CompactSlot> = usage.context
    ? [["ctx", usage.context.compact]]
    : usage.tokensFallback
      ? [["tokens", usage.tokensFallback]]
      : [["cost", usage.cost]];

  if (activeFlash) {
    // Protect perm, waiting, and remote first; preserve Esc while busy; keep identity/metric when room permits.
    applySteps(slots, measure, innerWidth, [
      [["perm", perm?.compact]],
      [["waiting", waiting?.compact]],
      [["remote", remote]],
    ]);
    const protectedW = measure(slots);
    const maxRightBudget = protectedW > 0 ? innerWidth - protectedW - RIGHT_GAP_WIDTH : innerWidth;
    const plan = planFlashRight(activeFlash, busyInterrupt, maxRightBudget, copy, theme);
    const targetLeftCap =
      plan.reserveWidth > 0
        ? Math.max(protectedW, innerWidth - plan.reserveWidth - RIGHT_GAP_WIDTH)
        : protectedW;
    applySteps(slots, measure, targetLeftCap, [
      [["id", idChunk]],
      primaryMetric,
      [["agents", agentCompact]],
    ]);
    const left = formatCluster(slots, COMPACT_SIGNAL_ORDER, COMPACT_METRIC_ORDER, sep, metricSep);
    const rightBudget = left.width > 0 ? innerWidth - left.width - RIGHT_GAP_WIDTH : innerWidth;
    const right = renderFlashRight(activeFlash, busyInterrupt, rightBudget, copy, sep, theme);
    return alignLeftRight(
      prefix,
      innerWidth,
      left.styled,
      left.width,
      right?.styled ?? "",
      right?.width ?? 0,
    );
  }

  applySteps(slots, measure, innerWidth, [
    [["id", idChunk]],
    [["perm", perm?.compact]],
    [["waiting", waiting?.compact]],
    [["remote", remote]],
    [["agents", agentCompact]],
    primaryMetric,
    [["status", status]],
  ]);

  const baseWidth = measure(slots);
  const availForRight = baseWidth > 0 ? innerWidth - baseWidth - RIGHT_GAP_WIDTH : innerWidth;
  const rightChunk = rightHintFor(availForRight);
  const leftBudget = rightChunk
    ? Math.max(0, innerWidth - rightChunk.width - RIGHT_GAP_WIDTH)
    : innerWidth;

  applySteps(slots, measure, leftBudget, [
    [["tps", usage.tps]],
    [["perm", perm?.full]],
    [["waiting", waiting?.full]],
    [["agents", agentWithTasks]],
    [["ctx", usage.context?.full]],
    [["cost", usage.cost]],
    [
      [
        "id",
        !identityTruncated && id.base && id.effort
          ? makeChunk(`${id.base} ${id.effort}`, theme.footer.model)
          : undefined,
      ],
    ],
  ]);

  const left = formatCluster(slots, COMPACT_SIGNAL_ORDER, COMPACT_METRIC_ORDER, sep, metricSep);
  return alignLeftRight(
    prefix,
    innerWidth,
    left.styled,
    left.width,
    rightChunk?.styled ?? "",
    rightChunk?.width ?? 0,
  );
}

function resolveAgentLeftTexts(
  agent: FooterAgent,
  s: FooterStrings,
): { readonly taskText: string; readonly actionText: string } {
  const rawTask = agent.task ? sanitizeSingleLine(agent.task) : "";
  const rawDetail = agent.detail ? sanitizeSingleLine(agent.detail) : "";
  if (agent.waiting) {
    const actionText =
      rawDetail && rawDetail !== rawTask
        ? WAITING_PREFIX_RE.test(rawDetail)
          ? rawDetail
          : s.awaitingApprovalWith(rawDetail)
        : s.awaitingApproval;
    return { taskText: rawTask, actionText };
  }
  return {
    taskText: rawTask,
    actionText: rawDetail && rawDetail !== rawTask ? rawDetail : "",
  };
}

function collectRightAgentMetrics(
  agent: FooterAgent,
  s: FooterStrings,
  theme: ScreenTheme,
  nowMs: number,
): StyledChunk[] {
  const chunks: StyledChunk[] = [];
  if (agent.startedAtMs !== undefined && Number.isFinite(agent.startedAtMs)) {
    chunks.push(
      makeChunk(formatElapsedSeconds((nowMs - agent.startedAtMs) / 1000), theme.footer.metric),
    );
  }
  if (agent.toolCount !== undefined && Number.isFinite(agent.toolCount) && agent.toolCount > 0) {
    chunks.push(makeChunk(s.toolsCount(Math.round(agent.toolCount)), theme.footer.metric));
  }
  if (agent.tokens !== undefined && Number.isFinite(agent.tokens) && agent.tokens > 0) {
    chunks.push(makeChunk(`${formatCompactTokens(agent.tokens)} tok`, theme.footer.metric));
  }
  return chunks;
}

function appendAgentDetails(
  leftChunks: StyledChunk[],
  taskText: string,
  actionText: string,
  waiting: boolean,
  contentRoom: number,
  theme: ScreenTheme,
): void {
  if (contentRoom < 4 || (!taskText && !actionText)) return;
  const actionStyle = waiting ? theme.footer.agentWaiting : theme.footer.metric;
  if (!taskText) {
    leftChunks.push(makeChunk(truncateProse(actionText, contentRoom), actionStyle));
    return;
  }
  if (!actionText) {
    leftChunks.push(makeChunk(truncateProse(taskText, contentRoom), theme.footer.metricStrong));
    return;
  }

  const taskW = visibleWidth(taskText);
  const actionW = visibleWidth(actionText);
  const avail = contentRoom - SEP_WIDTH;
  if (waiting) {
    if (actionW + Math.min(taskW, AGENT_MIN_DETAIL_WIDTH) <= avail) {
      leftChunks.push(
        makeChunk(truncateProse(taskText, avail - actionW), theme.footer.metricStrong),
        makeChunk(actionText, actionStyle),
      );
    } else {
      leftChunks.push(makeChunk(truncateProse(actionText, contentRoom), actionStyle));
    }
    return;
  }

  if (
    Math.min(taskW, AGENT_MIN_DETAIL_WIDTH) + Math.min(actionW, AGENT_MIN_DETAIL_WIDTH) <=
    avail
  ) {
    const taskBudget = Math.min(taskW, Math.max(Math.ceil(avail / 2), avail - actionW));
    const taskChunk = makeChunk(truncateProse(taskText, taskBudget), theme.footer.metricStrong);
    leftChunks.push(
      taskChunk,
      makeChunk(truncateProse(actionText, avail - taskChunk.width), actionStyle),
    );
    return;
  }
  leftChunks.push(makeChunk(truncateProse(taskText, contentRoom), theme.footer.metricStrong));
}

function renderAgentRow(
  agent: FooterAgent,
  indent: string,
  maxWidth: number,
  s: FooterStrings,
  sep: string,
  metricSep: string,
  theme: ScreenTheme,
  nowMs: number,
): string {
  const labelText = sanitizeSingleLine(agent.label);
  const { taskText, actionText } = resolveAgentLeftTexts(agent, s);
  const metricCandidates = collectRightAgentMetrics(agent, s, theme, nowMs);
  const hasSecondary = Boolean(taskText || actionText || metricCandidates.length > 0);
  const labelLimit = hasSecondary
    ? Math.min(
        maxWidth,
        AGENT_LABEL_MAX_WIDTH,
        Math.max(MIN_IDENTITY_WIDTH, Math.floor(maxWidth * 0.3)),
      )
    : maxWidth;
  const labelChunk = makeChunk(truncateIdentity(labelText, labelLimit), theme.footer.agentLabel);

  // Protect waiting approval text (highest priority) or a readable task/action snippet before right metrics.
  const primaryText = agent.waiting ? actionText : taskText || actionText;
  const primaryFloor = primaryText
    ? SEP_WIDTH +
      (agent.waiting
        ? visibleWidth(primaryText)
        : Math.min(visibleWidth(primaryText), MIN_IDENTITY_WIDTH))
    : 0;
  const maxRightBudget = Math.max(0, maxWidth - labelChunk.width - primaryFloor - RIGHT_GAP_WIDTH);
  const keptMetrics: StyledChunk[] = [];
  let rightWidth = 0;
  for (const chunk of metricCandidates) {
    const needed = keptMetrics.length > 0 ? METRIC_SEP_WIDTH + chunk.width : chunk.width;
    if (rightWidth + needed <= maxRightBudget) {
      keptMetrics.push(chunk);
      rightWidth += needed;
    }
  }

  const leftBudget = rightWidth > 0 ? maxWidth - rightWidth - RIGHT_GAP_WIDTH : maxWidth;
  const leftChunks: StyledChunk[] = [labelChunk];
  appendAgentDetails(
    leftChunks,
    taskText,
    actionText,
    agent.waiting === true,
    leftBudget - labelChunk.width - SEP_WIDTH,
    theme,
  );
  const nonEmptyLeft = leftChunks.filter((c) => c.width > 0);
  return alignLeftRight(
    indent,
    maxWidth,
    nonEmptyLeft.map((c) => c.styled).join(sep),
    measureList(nonEmptyLeft, SEP_WIDTH),
    keptMetrics.map((c) => c.styled).join(metricSep),
    rightWidth,
  );
}

/** Renders the live running subagents group (header + up to `maxDetailRows` indented rows). */
export function renderAgentGroup(
  state: FooterState | null,
  safeWidth: number,
  maxDetailRows: number,
  copy: ScreenCopy,
  theme: ScreenTheme,
  nowMs = Date.now(),
): string[] {
  const active = activeAgentsOf(state);
  if (active.length === 0) return [];

  const s = STRINGS[copy.locale];
  const { prefix, innerWidth, rightGutter } = gutterFor(safeWidth);
  const sep = theme.footer.separator(SEP_PLAIN);
  const metricSep = theme.footer.separator(METRIC_SEP_PLAIN);
  const waitingCount = active.filter((a) => a.waiting === true).length;
  const headerStyle = waitingCount > 0 ? theme.footer.agentWaiting : theme.footer.agentHeader;

  const lead = makeChunk(s.agentsLead(active.length), headerStyle);
  const compactLead = makeChunk(s.agentsCompact(active.length), headerStyle);
  const cmd = makeChunk(TASKS_CMD, theme.footer.hint);
  const wait =
    maxDetailRows === 0 && waitingCount > 0
      ? makeChunk(s.waitingCount(waitingCount), theme.footer.agentWaiting)
      : null;

  const candidates: readonly (readonly StyledChunk[])[] = wait
    ? [
        [lead, wait, cmd],
        [compactLead, wait, cmd],
        [lead, cmd],
        [compactLead, cmd],
      ]
    : [
        [lead, cmd],
        [compactLead, cmd],
      ];
  const matched = candidates.find((parts) => measureList(parts, SEP_WIDTH) <= innerWidth);
  const lines = [
    matched
      ? `${prefix}${matched.map((c) => c.styled).join(sep)}`
      : `${prefix}${headerStyle(truncatePlain(compactLead.plain, innerWidth))}`,
  ];
  if (maxDetailRows <= 0) return lines;

  const ordered =
    waitingCount > 0
      ? [...active.filter((a) => a.waiting === true), ...active.filter((a) => a.waiting !== true)]
      : active;
  const rowIndent = safeWidth >= MIN_BOTH_GUTTERS_COLS ? AGENT_INDENT : prefix;
  const rowBudget = Math.max(1, safeWidth - rowIndent.length - rightGutter);
  for (const agent of ordered.slice(0, maxDetailRows)) {
    lines.push(renderAgentRow(agent, rowIndent, rowBudget, s, sep, metricSep, theme, nowMs));
  }
  return lines;
}
