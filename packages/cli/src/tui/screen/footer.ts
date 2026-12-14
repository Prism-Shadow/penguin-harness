import { visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import {
  MAX_SPARKLINE_SAMPLES,
  buildFooterCacheKey,
  buildWorkspacePathVariants,
  formatCompactTokens,
  formatPermissionMode,
  formatSparkline,
  formatUsageSummary,
  makeChunk,
  shortenWorkspacePath,
  splitModelProvider,
  truncateIdentity,
  truncatePlain,
  truncateProse,
  type FormattedPermission,
  type FormattedUsage,
  type StyledChunk,
} from "./footer-format.js";
import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { FooterAgent, FooterFlash, FooterState, ScreenLocale } from "./types.js";

export { formatCompactTokens, shortenWorkspacePath };

const LEFT_GUTTER = "  ";
const LEFT_GUTTER_WIDTH = 2;
const AGENT_INDENT = "    ";
const AGENT_INDENT_WIDTH = 4;
const MIN_GUTTER_WIDTH = 8;
const SEP_PLAIN = " · ";
const SEP_WIDTH = 3;
const UNIT_GAP = "  ";
const UNIT_GAP_WIDTH = 2;
const RIGHT_GAP_WIDTH = 2;
const MIN_IDENTITY_WIDTH = 12;
const MAX_VISIBLE_AGENT_ROWS = 2;
const PERCENTILES_MIN_COLS = 96;
const TASKS_CMD = "/tasks";
const PERMISSIONS_CMD = "/permissions";

export const FOOTER_TWO_ROW_MIN_ROWS = 16;
export const FOOTER_FULL_MIN_ROWS = 21;

type HeightTier = "compact" | "short" | "full";
type IdentityKey = "model" | "path" | "title" | "branch";
type MetricSlot =
  "perm" | "remote" | "status" | "io" | "rw" | "ch" | "cost" | "ctx" | "tokens" | "tps";
type CompactSlot =
  "id" | "perm" | "remote" | "status" | "agents" | "cost" | "ctx" | "tokens" | "tps";
type SpeedSlot = "speed" | "mean" | "p10" | "p95" | "ttft";
type SlotStep<K extends string> = readonly (readonly [K, StyledChunk | undefined])[];

export interface FooterContext {
  readonly interruptible?: boolean;
  readonly hasToolOutput?: boolean;
  readonly toolsExpanded?: boolean;
}

export type FooterHintMode = "idle" | "busy" | "approval" | "overlay" | "exit-confirm";

const DEFAULT_FOOTER_CONTEXT: FooterContext = {};
const SIGNAL_ORDER: readonly MetricSlot[] = ["perm", "remote", "status"];
const METRIC_ORDER: readonly MetricSlot[] = ["io", "rw", "ch", "cost", "ctx", "tokens", "tps"];
const COMPACT_SIGNAL_ORDER: readonly CompactSlot[] = ["id", "perm", "remote", "status", "agents"];
const COMPACT_METRIC_ORDER: readonly CompactSlot[] = ["cost", "ctx", "tokens", "tps"];
const SPEED_ORDER: readonly SpeedSlot[] = ["speed", "mean", "p10", "p95", "ttft"];

const STRINGS = {
  en: {
    commands: "/ commands",
    model: "Ctrl+L model",
    interrupt: "Esc interrupt",
    queue: "Alt+Enter queue",
    expandTools: "Ctrl+O expand",
    collapseTools: "Ctrl+O collapse",
    agentsLead: (n: number) => (n === 1 ? "1 running agent" : `${n} running agents`),
    agentsCompact: (n: number) => (n === 1 ? "1 agent" : `${n} agents`),
    awaitingApproval: "awaiting approval",
    waitingCount: (n: number) => `${n} awaiting approval`,
    toolsCount: (n: number) => (n === 1 ? "1 tool" : `${n} tools`),
  },
  zh: {
    commands: "/ 命令",
    model: "Ctrl+L 模型",
    interrupt: "Esc 中断",
    queue: "Alt+Enter 续发",
    expandTools: "Ctrl+O 展开",
    collapseTools: "Ctrl+O 折叠",
    agentsLead: (n: number) => `${n} 个运行中代理`,
    agentsCompact: (n: number) => `${n} 个代理`,
    awaitingApproval: "待批准",
    waitingCount: (n: number) => `${n} 待批准`,
    toolsCount: (n: number) => `${n} 次工具`,
  },
} as const;

type FooterStrings = (typeof STRINGS)[ScreenLocale];

function resolveHeightTier(
  getRows: (() => number) | undefined,
  hintMode: FooterHintMode,
): HeightTier {
  const raw = getRows ? getRows() : 24;
  const rows = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  if ((hintMode !== "idle" && hintMode !== "busy") || rows < FOOTER_TWO_ROW_MIN_ROWS)
    return "compact";
  return rows < FOOTER_FULL_MIN_ROWS ? "short" : "full";
}

function gutterFor(safeWidth: number): { readonly prefix: string; readonly innerWidth: number } {
  return safeWidth >= MIN_GUTTER_WIDTH
    ? { prefix: LEFT_GUTTER, innerWidth: safeWidth - LEFT_GUTTER_WIDTH }
    : { prefix: "", innerWidth: safeWidth };
}

function extractIdentity(state: FooterState | null): {
  readonly base: string;
  readonly effort: string;
  readonly provider: string;
} {
  const rawModel = state?.model ? sanitizeSingleLine(state.model) : "";
  const parts = rawModel ? splitModelProvider(rawModel) : null;
  return {
    base: parts?.id || (state?.agent ? sanitizeSingleLine(state.agent) : ""),
    effort: rawModel && state?.thinkingLevel ? sanitizeSingleLine(state.thinkingLevel) : "",
    provider: parts?.provider ? ` ${parts.provider}` : "",
  };
}

function extractSignals(
  state: FooterState | null,
  copy: ScreenCopy,
  theme: ScreenTheme,
): {
  readonly perm?: FormattedPermission | undefined;
  readonly remote?: StyledChunk | undefined;
  readonly status?: StyledChunk | undefined;
} {
  const statusClean = state?.statusText ? sanitizeSingleLine(state.statusText) : "";
  return {
    perm: formatPermissionMode(state?.approvalMode, copy.locale, theme),
    remote: state?.remote === true ? makeChunk(copy.footerRemote, theme.accent) : undefined,
    status: statusClean ? makeChunk(statusClean, theme.accent) : undefined,
  };
}

function pairChunks(a?: StyledChunk, b?: StyledChunk): StyledChunk | undefined {
  return a && b
    ? {
        plain: `${a.plain} ${b.plain}`,
        styled: `${a.styled} ${b.styled}`,
        width: a.width + 1 + b.width,
      }
    : (a ?? b);
}

function measureList(chunks: readonly StyledChunk[], sepWidth: number): number {
  if (chunks.length === 0) return 0;
  let total = (chunks.length - 1) * sepWidth;
  for (const c of chunks) total += c.width;
  return total;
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
): { readonly styled: string; readonly width: number } {
  const signals = collectSlots(slots, signalOrder);
  const metrics = collectSlots(slots, metricOrder);
  const sigW = measureList(signals, SEP_WIDTH);
  const metW = measureList(metrics, UNIT_GAP_WIDTH);
  const width = sigW > 0 && metW > 0 ? sigW + SEP_WIDTH + metW : sigW + metW;
  const sigS = signals.map((c) => c.styled).join(sepStyled);
  const metS = metrics.map((c) => c.styled).join(UNIT_GAP);
  return {
    styled: signals.length > 0 && metrics.length > 0 ? `${sigS}${sepStyled}${metS}` : sigS || metS,
    width,
  };
}

function alignLeftRight(
  prefix: string,
  innerWidth: number,
  leftStyled: string,
  leftWidth: number,
  rightStyled: string,
  rightWidth: number,
): string {
  if (rightWidth === 0) return leftWidth > 0 ? `${prefix}${leftStyled}` : "";
  if (leftWidth === 0) {
    return `${prefix}${" ".repeat(Math.max(0, innerWidth - rightWidth))}${rightStyled}`;
  }
  return `${prefix}${leftStyled}${" ".repeat(Math.max(RIGHT_GAP_WIDTH, innerWidth - leftWidth - rightWidth))}${rightStyled}`;
}

function buildHintChunks(
  hintMode: FooterHintMode,
  context: FooterContext,
  copy: ScreenCopy,
  theme: ScreenTheme,
  maxWidth: number,
): { readonly styled: string; readonly width: number } | null {
  if (maxWidth <= 0 || (hintMode !== "idle" && hintMode !== "busy")) return null;
  const s = STRINGS[copy.locale];
  const hint = theme.footer.hint;
  const anchor = makeChunk(hintMode === "idle" ? copy.footerHintsIdle : copy.footerHintsBusy, hint);
  if (anchor.width === 0 || anchor.width > maxWidth) return null;

  const toolToggle = context.hasToolOutput
    ? makeChunk(context.toolsExpanded ? s.collapseTools : s.expandTools, hint)
    : null;
  const ranked: Array<{ readonly order: number; readonly chunk: StyledChunk }> =
    hintMode === "idle"
      ? [
          { order: 2, chunk: makeChunk(s.commands, hint) },
          ...(toolToggle ? [{ order: 1, chunk: toolToggle }] : []),
          { order: 0, chunk: makeChunk(s.model, hint) },
          { order: 3, chunk: makeChunk(PERMISSIONS_CMD, hint) },
        ]
      : [
          ...(context.interruptible !== false
            ? [{ order: 0, chunk: makeChunk(s.interrupt, hint) }]
            : []),
          { order: 1, chunk: makeChunk(s.queue, hint) },
          ...(toolToggle ? [{ order: 2, chunk: toolToggle }] : []),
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
    styled: chosen.map((i) => i.chunk.styled).join(theme.footer.separator(SEP_PLAIN)),
    width: usedWidth,
  };
}

export class FooterBar implements Component {
  private state: FooterState | null;
  private hintMode: FooterHintMode = "idle";
  private context: FooterContext = DEFAULT_FOOTER_CONTEXT;
  private flash: FooterFlash | null = null;
  private theme: ScreenTheme;
  private copy: ScreenCopy;
  private readonly getTerminalRows: (() => number) | undefined;
  private lastStateKey: string;
  private cachedWidth = -1;
  private cachedTier: HeightTier | null = null;
  private cachedLines: readonly string[] | null = null;

  constructor(
    state: FooterState | null,
    theme: ScreenTheme,
    copy: ScreenCopy,
    getTerminalRows?: () => number,
  ) {
    this.state = state;
    this.theme = theme;
    this.copy = copy;
    this.getTerminalRows = getTerminalRows;
    this.lastStateKey = buildFooterCacheKey(
      state,
      this.hintMode,
      copy.locale,
      true,
      false,
      false,
      null,
    );
  }

  update(
    state: FooterState | null,
    hintMode: FooterHintMode,
    copy: ScreenCopy,
    context: FooterContext = DEFAULT_FOOTER_CONTEXT,
    flash: FooterFlash | null = null,
  ): void {
    const nextKey = buildFooterCacheKey(
      state,
      hintMode,
      copy.locale,
      context.interruptible !== false,
      Boolean(context.hasToolOutput),
      Boolean(context.toolsExpanded),
      flash,
    );
    if (nextKey === this.lastStateKey && this.copy === copy) return;
    this.state = state;
    this.hintMode = hintMode;
    this.copy = copy;
    this.context = context;
    this.flash = flash;
    this.lastStateKey = nextKey;
    this.cachedLines = null;
  }

  invalidate(): void {
    this.cachedLines = null;
  }

  render(width: number): readonly string[] {
    const safeWidth = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
    const tier = resolveHeightTier(this.getTerminalRows, this.hintMode);
    if (this.cachedLines !== null && this.cachedWidth === safeWidth && this.cachedTier === tier) {
      return this.cachedLines;
    }
    this.cachedWidth = safeWidth;
    this.cachedTier = tier;

    if (this.hintMode === "exit-confirm") {
      const { prefix, innerWidth } = gutterFor(safeWidth);
      return (this.cachedLines = [
        `${prefix}${this.theme.warning(truncatePlain(this.copy.footerExitConfirm, innerWidth))}`,
      ]);
    }
    if (this.hintMode === "overlay" || this.hintMode === "approval") {
      return (this.cachedLines = [this.renderCompactRow(safeWidth, this.hintMode === "overlay")]);
    }

    const flashLine = this.renderFlashLine(safeWidth);
    if (tier === "compact") {
      return (this.cachedLines = [flashLine ?? this.renderCompactRow(safeWidth, true)]);
    }

    const usage = formatUsageSummary(this.state?.usage, this.copy, this.theme);
    const out = [...this.renderAgentGroup(safeWidth, tier === "full" ? MAX_VISIBLE_AGENT_ROWS : 0)];
    const l1 = this.renderIdentityRow(safeWidth);
    if (l1) out.push(l1);

    if (tier === "short") {
      if (flashLine) {
        out.push(flashLine);
      } else {
        const rows = this.renderMetricsRows(safeWidth, usage, true, true, false);
        if (rows.length > 0) out.push(...rows);
        else {
          const fallback = this.renderSpeedHintsRow(safeWidth, usage);
          if (fallback) out.push(fallback);
        }
      }
    } else if (flashLine) {
      out.push(...this.renderMetricsRows(safeWidth, usage, false, false, false), flashLine);
    } else if (usage.hasSpeedOrTiming) {
      out.push(...this.renderMetricsRows(safeWidth, usage, false, false, false));
      const l3 = this.renderSpeedHintsRow(safeWidth, usage);
      if (l3) out.push(l3);
    } else {
      out.push(...this.renderMetricsRows(safeWidth, usage, false, true, true));
    }

    return (this.cachedLines = out.length > 0 ? out : [""]);
  }

  private renderFlashLine(safeWidth: number): string | null {
    if (!this.flash || (this.hintMode !== "idle" && this.hintMode !== "busy")) return null;
    const clean = sanitizeSingleLine(this.flash.text).trim();
    if (!clean) return null;
    const { prefix, innerWidth } = gutterFor(safeWidth);
    return `${prefix}${this.theme.tone(this.flash.tone ?? "success", truncatePlain(clean, innerWidth))}`;
  }

  private renderAgentGroup(safeWidth: number, maxDetailRows: number): string[] {
    const active = (this.state?.agents ?? []).filter((a) => sanitizeSingleLine(a.label).length > 0);
    if (active.length === 0) return [];

    const s = STRINGS[this.copy.locale];
    const { prefix, innerWidth } = gutterFor(safeWidth);
    const sep = this.theme.footer.separator(SEP_PLAIN);
    const waitingCount = active.filter((a) => a.waiting === true).length;
    const headerStyle =
      waitingCount > 0 ? this.theme.footer.agentWaiting : this.theme.footer.agentHeader;

    const lead = makeChunk(s.agentsLead(active.length), headerStyle);
    const compactLead = makeChunk(s.agentsCompact(active.length), headerStyle);
    const cmd = makeChunk(TASKS_CMD, this.theme.footer.hint);
    const wait =
      maxDetailRows === 0 && waitingCount > 0
        ? makeChunk(s.waitingCount(waitingCount), this.theme.footer.agentWaiting)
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

    const ordered = [...active.filter((a) => a.waiting), ...active.filter((a) => !a.waiting)];
    const rowIndent = safeWidth >= 12 ? AGENT_INDENT : prefix;
    const rowBudget = Math.max(
      1,
      safeWidth - (safeWidth >= 12 ? AGENT_INDENT_WIDTH : prefix.length),
    );
    for (const agent of ordered.slice(0, maxDetailRows)) {
      lines.push(this.renderAgentRow(agent, rowIndent, rowBudget, s, sep));
    }
    return lines;
  }

  private renderAgentRow(
    agent: FooterAgent,
    indent: string,
    maxWidth: number,
    s: FooterStrings,
    sep: string,
  ): string {
    const labelText = sanitizeSingleLine(agent.label);
    const detailText = agent.detail ? sanitizeSingleLine(agent.detail) : "";
    const tailChunks: StyledChunk[] = [];
    if (agent.waiting) {
      tailChunks.push(makeChunk(s.awaitingApproval, this.theme.footer.agentWaiting));
    } else {
      if (
        agent.toolCount !== undefined &&
        Number.isFinite(agent.toolCount) &&
        agent.toolCount > 0
      ) {
        tailChunks.push(
          makeChunk(s.toolsCount(Math.round(agent.toolCount)), this.theme.footer.metric),
        );
      }
      if (agent.tokens !== undefined && Number.isFinite(agent.tokens) && agent.tokens > 0) {
        tailChunks.push(
          makeChunk(`${formatCompactTokens(agent.tokens)} tok`, this.theme.footer.metric),
        );
      }
    }

    const labelCap = Math.min(
      visibleWidth(labelText),
      maxWidth,
      Math.max(8, Math.floor(maxWidth * 0.35)),
    );
    const labelClipped =
      visibleWidth(labelText) > labelCap && (detailText || tailChunks.length > 0)
        ? truncateIdentity(labelText, labelCap)
        : truncateIdentity(labelText, maxWidth);
    const labelChunk = makeChunk(labelClipped, this.theme.footer.agentLabel);

    const keptTail: StyledChunk[] = [];
    let used = labelChunk.width;
    for (const chunk of tailChunks) {
      if (used + SEP_WIDTH + chunk.width <= maxWidth) {
        keptTail.push(chunk);
        used += SEP_WIDTH + chunk.width;
      }
    }
    const detailRoom = maxWidth - used - SEP_WIDTH;
    const detailChunk =
      detailText && detailRoom >= 4
        ? makeChunk(truncateProse(detailText, detailRoom), this.theme.footer.metric)
        : null;
    return `${indent}${[labelChunk, ...(detailChunk ? [detailChunk] : []), ...keptTail].map((c) => c.styled).join(sep)}`;
  }

  private renderIdentityRow(safeWidth: number): string {
    const state = this.state;
    if (!state) return "";

    const { prefix, innerWidth } = gutterFor(safeWidth);
    const sep = this.theme.footer.separator(SEP_PLAIN);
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
            styled: `${this.theme.footer.model(basePlain)}${this.theme.footer.provider(id.provider)}`,
            width: visibleWidth(fullPlain),
          };
        }
      }
      if (visibleWidth(basePlain) <= budget) return makeChunk(basePlain, this.theme.footer.model);
      if (id.effort) {
        const room = budget - visibleWidth(id.effort) - 1;
        if (room >= 8) {
          const combined = `${truncateIdentity(id.base, room)} ${id.effort}`;
          if (visibleWidth(combined) <= budget) return makeChunk(combined, this.theme.footer.model);
        }
      }
      return makeChunk(truncateIdentity(id.base, budget), this.theme.footer.model);
    };

    const fullW: Record<IdentityKey, number> = {
      model: id.base ? visibleWidth(id.effort ? `${id.base} ${id.effort}` : id.base) : 0,
      path: visibleWidth(preferredPath),
      title: visibleWidth(titleText),
      branch: visibleWidth(branchText),
    };
    const floorW: Record<IdentityKey, number> = {
      model: Math.min(fullW.model, 14),
      branch: Math.min(fullW.branch, 14),
      path: Math.min(fullW.path, 8),
      title: Math.min(fullW.title, 8),
    };

    const minNeeded = (keys: readonly IdentityKey[]): number =>
      (keys.length - 1) * SEP_WIDTH + keys.reduce((sum, k) => sum + floorW[k], 0);
    for (const dropKey of ["title", "path", "branch"] as const) {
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
      const contentBudget = Math.max(1, innerWidth - (kept.length - 1) * SEP_WIDTH);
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
      grant("branch", Math.max(20, Math.floor(contentBudget * 0.32)));
      grant("path", Math.max(16, fullW.path));
      grant("title", fullW.title);
      for (const k of ["model", "branch", "path", "title"] as const) grant(k, fullW[k]);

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

    const chunks = kept.map((k) =>
      k === "model"
        ? buildModelChunk(budgets.model, includeProvider)
        : k === "path"
          ? makeChunk(truncatePlain(chosenPath, budgets.path), this.theme.footer.path)
          : k === "title"
            ? makeChunk(truncateProse(titleText, budgets.title), this.theme.footer.title)
            : makeChunk(truncateIdentity(branchText, budgets.branch), this.theme.footer.branch),
    );
    return chunks.some((c) => c.width > 0)
      ? `${prefix}${chunks.map((c) => c.styled).join(sep)}`
      : "";
  }

  private renderMetricsRows(
    safeWidth: number,
    usage: FormattedUsage,
    inlineSpeed: boolean,
    inlineHints: boolean,
    allowL3Fallback: boolean,
  ): string[] {
    const { prefix, innerWidth } = gutterFor(safeWidth);
    const built = this.composeMetricsCluster(innerWidth, usage, inlineSpeed);
    if (!inlineHints) return built.width > 0 ? [`${prefix}${built.styled}`] : [];

    const hintBudget = built.width > 0 ? innerWidth - built.width - RIGHT_GAP_WIDTH : innerWidth;
    const hints = buildHintChunks(this.hintMode, this.context, this.copy, this.theme, hintBudget);
    if (hints) {
      return [
        alignLeftRight(prefix, innerWidth, built.styled, built.width, hints.styled, hints.width),
      ];
    }
    if (!allowL3Fallback) return built.width > 0 ? [`${prefix}${built.styled}`] : [];

    const rows: string[] = [];
    if (built.width > 0) rows.push(`${prefix}${built.styled}`);
    const l3Hints = buildHintChunks(this.hintMode, this.context, this.copy, this.theme, innerWidth);
    if (l3Hints)
      rows.push(alignLeftRight(prefix, innerWidth, "", 0, l3Hints.styled, l3Hints.width));
    return rows;
  }

  private composeMetricsCluster(
    maxWidth: number,
    usage: FormattedUsage,
    includeInlineSpeed: boolean,
  ): { readonly styled: string; readonly width: number } {
    const sep = this.theme.footer.separator(SEP_PLAIN);
    const { perm, remote, status } = extractSignals(this.state, this.copy, this.theme);
    const ioUnit = pairChunks(usage.input, usage.output);
    const rwUnit = pairChunks(usage.cacheRead, usage.cacheWrite);
    const permCompact =
      perm && perm.compact.width > maxWidth
        ? makeChunk(truncateIdentity(perm.compact.plain, maxWidth), perm.style)
        : perm?.compact;

    const slots: Partial<Record<MetricSlot, StyledChunk>> = {};
    const measure = (cur: Partial<Record<MetricSlot, StyledChunk>>): number =>
      formatCluster(cur, SIGNAL_ORDER, METRIC_ORDER, sep).width;

    applySteps(slots, measure, maxWidth, [
      [["perm", permCompact]],
      [["remote", remote]],
      [["ctx", usage.context?.compact]],
      ...(includeInlineSpeed ? [[["tps", usage.tps] as const]] : []),
      [["cost", usage.cost]],
      [["status", status]],
      [["ch", usage.cacheHit?.compact]],
      [["perm", perm?.full]],
      [["ctx", usage.context?.full]],
      [["tokens", usage.tokensFallback]],
      [["io", ioUnit]],
      ...(rwUnit
        ? [
            [
              ["rw", rwUnit] as const,
              ...(usage.cacheHit ? [["ch", usage.cacheHit.full] as const] : []),
            ],
          ]
        : []),
    ]);
    return formatCluster(slots, SIGNAL_ORDER, METRIC_ORDER, sep);
  }

  private renderSpeedHintsRow(safeWidth: number, usage: FormattedUsage): string {
    const { prefix, innerWidth } = gutterFor(safeWidth);
    const sparkText = formatSparkline(
      usage.speedTrend,
      innerWidth < 58 ? 5 : MAX_SPARKLINE_SAMPLES,
    );
    const sparkChunk = sparkText ? makeChunk(sparkText, this.theme.footer.sparkline) : undefined;

    const slots: Partial<Record<SpeedSlot, StyledChunk>> = {};
    const measure = (cur: Partial<Record<SpeedSlot, StyledChunk>>): number =>
      measureList(collectSlots(cur, SPEED_ORDER), UNIT_GAP_WIDTH);

    applySteps(slots, measure, innerWidth, [
      [["speed", usage.tps]],
      [["ttft", usage.ttft]],
      [["speed", pairChunks(sparkChunk, usage.tps)]],
    ]);

    const anchorPlain =
      this.hintMode === "idle" ? this.copy.footerHintsIdle : this.copy.footerHintsBusy;
    const coreWidth = measure(slots);
    const anchorReserve =
      anchorPlain && coreWidth + RIGHT_GAP_WIDTH + visibleWidth(anchorPlain) <= innerWidth
        ? RIGHT_GAP_WIDTH + visibleWidth(anchorPlain)
        : 0;

    applySteps(slots, measure, innerWidth - anchorReserve, [
      [["mean", usage.tpsMean]],
      ...(safeWidth >= PERCENTILES_MIN_COLS
        ? [[["p10", usage.tpsP10] as const, ["p95", usage.tpsP95] as const]]
        : []),
    ]);

    const leftList = collectSlots(slots, SPEED_ORDER);
    const leftWidth = measureList(leftList, UNIT_GAP_WIDTH);
    const leftStyled = leftList.map((c) => c.styled).join(UNIT_GAP);
    const hints = buildHintChunks(
      this.hintMode,
      this.context,
      this.copy,
      this.theme,
      leftWidth > 0 ? innerWidth - leftWidth - RIGHT_GAP_WIDTH : innerWidth,
    );
    if (leftWidth === 0 && !hints) return "";
    return alignLeftRight(
      prefix,
      innerWidth,
      leftStyled,
      leftWidth,
      hints?.styled ?? "",
      hints?.width ?? 0,
    );
  }

  private renderCompactRow(safeWidth: number, includeHelp: boolean): string {
    const { prefix, innerWidth } = gutterFor(safeWidth);
    const sep = this.theme.footer.separator(SEP_PLAIN);
    const id = extractIdentity(this.state);
    const { perm, remote, status } = extractSignals(this.state, this.copy, this.theme);
    const usage = formatUsageSummary(this.state?.usage, this.copy, this.theme);

    const activeAgents = (this.state?.agents ?? []).filter(
      (a) => sanitizeSingleLine(a.label).length > 0,
    );
    const showAgents =
      activeAgents.length > 0 && (this.hintMode === "idle" || this.hintMode === "busy");
    const agentCompact = showAgents
      ? makeChunk(
          STRINGS[this.copy.locale].agentsCompact(activeAgents.length),
          activeAgents.some((a) => a.waiting)
            ? this.theme.footer.agentWaiting
            : this.theme.footer.agentHeader,
        )
      : undefined;
    const agentWithTasks = agentCompact
      ? {
          plain: `${agentCompact.plain}${SEP_PLAIN}${TASKS_CMD}`,
          styled: `${agentCompact.styled}${sep}${this.theme.footer.hint(TASKS_CMD)}`,
          width: agentCompact.width + SEP_WIDTH + visibleWidth(TASKS_CMD),
        }
      : undefined;

    const helpPlain = includeHelp
      ? this.hintMode === "idle"
        ? this.copy.footerHintsIdle
        : this.hintMode === "busy" || this.hintMode === "overlay"
          ? this.copy.footerHintsBusy
          : ""
      : "";
    const helpChunk = helpPlain ? makeChunk(helpPlain, this.theme.footer.hint) : undefined;

    let identityTruncated = false;
    let idChunk: StyledChunk | undefined;
    if (id.base) {
      let reserved = 0;
      for (const sig of [perm?.compact, remote, agentCompact, usage.context?.compact]) {
        if (sig && innerWidth - (reserved + SEP_WIDTH + sig.width) >= MIN_IDENTITY_WIDTH) {
          reserved += SEP_WIDTH + sig.width;
        }
      }
      const budget = Math.max(1, innerWidth - reserved);
      const idText =
        visibleWidth(id.base) > budget
          ? ((identityTruncated = true), truncateIdentity(id.base, budget))
          : id.base;
      idChunk = makeChunk(idText, this.theme.footer.model);
    }

    const slots: Partial<Record<CompactSlot, StyledChunk>> = {};
    const measure = (cur: Partial<Record<CompactSlot, StyledChunk>>): number =>
      formatCluster(cur, COMPACT_SIGNAL_ORDER, COMPACT_METRIC_ORDER, sep).width;

    const primaryMetric: SlotStep<CompactSlot> = usage.context
      ? [["ctx", usage.context.compact]]
      : usage.tokensFallback
        ? [["tokens", usage.tokensFallback]]
        : [["cost", usage.cost]];

    applySteps(slots, measure, innerWidth, [
      [["id", idChunk]],
      [["perm", perm?.compact]],
      [["remote", remote]],
      [["agents", agentCompact]],
      primaryMetric,
      [["status", status]],
    ]);

    const baseWidth = measure(slots);
    const rightChunk =
      helpChunk && baseWidth + (baseWidth > 0 ? RIGHT_GAP_WIDTH : 0) + helpChunk.width <= innerWidth
        ? helpChunk
        : null;
    const leftBudget = rightChunk
      ? Math.max(0, innerWidth - rightChunk.width - RIGHT_GAP_WIDTH)
      : innerWidth;

    applySteps(slots, measure, leftBudget, [
      [["tps", usage.tps]],
      [["perm", perm?.full]],
      [["agents", agentWithTasks]],
      [["ctx", usage.context?.full]],
      [["cost", usage.cost]],
      [
        [
          "id",
          !identityTruncated && id.base && id.effort
            ? makeChunk(`${id.base} ${id.effort}`, this.theme.footer.model)
            : undefined,
        ],
      ],
    ]);

    const left = formatCluster(slots, COMPACT_SIGNAL_ORDER, COMPACT_METRIC_ORDER, sep);
    return alignLeftRight(
      prefix,
      innerWidth,
      left.styled,
      left.width,
      rightChunk?.styled ?? "",
      rightChunk?.width ?? 0,
    );
  }
}
