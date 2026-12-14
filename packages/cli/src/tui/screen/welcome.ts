import {
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import type { ScreenCopy } from "./copy.js";
import { sanitizeMultiline, sanitizeSingleLine } from "./sanitize.js";
import type { ScreenTheme } from "./theme.js";
import type { SessionBanner } from "./types.js";

const GIT_DESCRIBE_SUFFIX_RE = /(?:-\d+-g[0-9a-f]{4,})?(?:-dirty)?$/i;
const TRAILING_PROVIDER_RE = /^(.*\S)\s+(\([^()]+\))$/;
const ACTION_TOKEN_RE = /(\/(?:login|model|default)\b|\bCtrl\+L\b)/g;
const PENGUIN_ART_WIDTH = 9;
const SIDE_BY_SIDE_MIN_WIDTH = 38;
const WIDE_ART_GAP_WIDTH = 52;

interface ShortcutHint {
  readonly keys: string;
  readonly desc: string;
}

/** True when `agent` refers to the built-in default Agent that need not be named in headers. */
export function isDefaultAgent(agent: string): boolean {
  const normalized = agent.trim().toLowerCase();
  return normalized.length === 0 || normalized === "default" || normalized === "default_agent";
}

/** Trim git-describe distance/hash/dirty suffixes from a displayed CLI version string. */
export function shortenBannerVersion(version: string | undefined): string {
  if (version === undefined) return "";
  const clean = sanitizeSingleLine(version);
  if (!clean) return "";
  return clean.replace(GIT_DESCRIBE_SUFFIX_RE, "") || clean;
}

/** Format the `Penguin <version>` identity title with crisp cyan/dim hierarchy. */
export function renderBannerTitle(
  version: string | undefined,
  theme: ScreenTheme,
  copy: ScreenCopy,
): string {
  const cleanVersion = shortenBannerVersion(version);
  const title = copy.bannerTitle(cleanVersion || undefined);
  const baseTitle = copy.bannerTitle(undefined);
  if (cleanVersion && title.startsWith(`${baseTitle} `)) {
    const suffix = title.slice(baseTitle.length + 1);
    return `${theme.accentBold(baseTitle)} ${theme.dim(suffix)}`;
  }
  return theme.accentBold(title);
}

/**
 * Compact 4-row original pixel-art Penguin mark (9 cells wide, strictly single-column glyphs,
 * zero emoji, native ANSI foreground colors only so light/dark terminals and NO_COLOR stay crisp).
 */
function renderPenguinArt(theme: ScreenTheme): readonly string[] {
  const coat = theme.accentBold;
  const eye = theme.bold;
  const beak = theme.warning;
  return [
    `  ${coat("▄▄▄▄▄")}  `,
    ` ${coat("█")} ${eye("▀")}${beak("▾")}${eye("▀")} ${coat("█")} `,
    `${coat("▄█▌")}   ${coat("▐█▄")}`,
    `  ${beak("▀▀")} ${beak("▀▀")}  `,
  ];
}

function styleModelLabel(rawModel: string, theme: ScreenTheme): string {
  const match = TRAILING_PROVIDER_RE.exec(rawModel);
  if (!match) return theme.bold(rawModel);
  return `${theme.bold(match[1]!)} ${theme.dim(match[2]!)}`;
}

function highlightActionTokens(text: string, theme: ScreenTheme): string {
  if (!theme.colorEnabled) return text;
  return text.replace(ACTION_TOKEN_RE, (token) => theme.accentBold(token));
}

function compactSetupTag(banner: SessionBanner, copy: ScreenCopy): string {
  if (banner.setup === "missing" && banner.hasReadyModels === true) {
    return copy.locale === "zh" ? "/model 选择模型" : "/model to choose";
  }
  return copy.bannerSetupTag;
}

function buildShortcutItems(
  banner: SessionBanner,
  cleanModel: string,
  copy: ScreenCopy,
): readonly ShortcutHint[] {
  const zh = copy.locale === "zh";
  const hasReady = banner.hasReadyModels === true;
  const modelItem: ShortcutHint = {
    keys: zh ? "/model（Ctrl+L）" : "/model (Ctrl+L)",
    desc: zh ? "切换" : "switch",
  };
  const loginItem: ShortcutHint = {
    keys: "/login",
    desc:
      banner.setup === "missing" && hasReady
        ? zh
          ? "供应商"
          : "providers"
        : zh
          ? "连接模型"
          : "connect",
  };
  const settingsItem: ShortcutHint = {
    keys: "/settings",
    desc: zh ? "偏好设置" : "preferences",
  };
  const resumeItem: ShortcutHint = {
    keys: "/resume",
    desc: zh ? "恢复会话" : "sessions",
  };
  const helpItem: ShortcutHint = {
    keys: "F1",
    desc: zh ? "帮助" : "help",
  };

  if (banner.setup === "missing") {
    if (!cleanModel && hasReady) {
      return [settingsItem, resumeItem, loginItem, helpItem];
    }
    if (cleanModel && hasReady) {
      return [settingsItem, resumeItem, helpItem];
    }
    return [modelItem, settingsItem, resumeItem, helpItem];
  }
  if (banner.setup === "unavailable") {
    return [settingsItem, resumeItem, helpItem];
  }
  return [modelItem, loginItem, helpItem, settingsItem, resumeItem];
}

function renderShortcutGrid(
  items: readonly ShortcutHint[],
  safeWidth: number,
  indent: string,
  theme: ScreenTheme,
): string[] {
  if (items.length === 0) return [];
  const indentW = visibleWidth(indent);
  const available = Math.max(1, safeWidth - indentW);
  const formatted = items.map((item) => {
    const sep = item.keys.endsWith("）") ? "" : " ";
    const plain = `${item.keys}${sep}${item.desc}`;
    const styled = `${theme.accent(item.keys)}${sep}${theme.dim(item.desc)}`;
    return { plain, styled, width: visibleWidth(plain) };
  });

  const colCandidates: readonly number[] =
    items.length === 4 ? [2, 1] : items.length >= 3 ? [3, 2, 1] : items.length === 2 ? [2, 1] : [1];

  let chosenCols = 1;
  let chosenGap = 2;
  let chosenColWidths: number[] = [];

  outer: for (const cols of colCandidates) {
    if (cols === 1) {
      chosenCols = 1;
      chosenColWidths = [Math.max(...formatted.map((f) => f.width))];
      break;
    }
    const colWidths = new Array<number>(cols).fill(0);
    for (let i = 0; i < formatted.length; i += 1) {
      const col = i % cols;
      colWidths[col] = Math.max(colWidths[col]!, formatted[i]!.width);
    }
    const sumCols = colWidths.reduce((acc, w) => acc + w, 0);
    for (const gap of [3, 2]) {
      if (sumCols + gap * (cols - 1) <= available) {
        chosenCols = cols;
        chosenGap = gap;
        chosenColWidths = colWidths;
        break outer;
      }
    }
  }

  const gapStr = " ".repeat(chosenGap);
  const rows: string[] = [];
  for (let start = 0; start < formatted.length; start += chosenCols) {
    const slice = formatted.slice(start, start + chosenCols);
    let line = indent;
    for (let col = 0; col < slice.length; col += 1) {
      const cell = slice[col]!;
      if (col > 0) line += gapStr;
      line += cell.styled;
      if (col < slice.length - 1) {
        const pad = Math.max(0, chosenColWidths[col]! - cell.width);
        if (pad > 0) line += " ".repeat(pad);
      }
    }
    rows.push(clipToWidth(line, safeWidth, theme.colorEnabled));
  }
  return rows;
}

function clipToWidth(text: string, maxWidth: number, colorEnabled: boolean): string {
  if (visibleWidth(text) <= maxWidth) return text;
  const clipped = truncateToWidth(text, maxWidth, "…");
  return colorEnabled ? clipped : stripTerminalSequences(clipped);
}

function pushWrapped(
  lines: string[],
  styledText: string,
  safeWidth: number,
  indent: string,
  colorEnabled: boolean,
): void {
  const indentW = visibleWidth(indent);
  const innerWidth = Math.max(1, safeWidth - indentW);
  for (const wrapped of wrapTextWithAnsi(styledText, innerWidth)) {
    const cleanWrapped = colorEnabled ? wrapped : stripTerminalSequences(wrapped);
    const row = `${indent}${cleanWrapped}`;
    lines.push(clipToWidth(row, safeWidth, colorEnabled));
  }
}

function pushNotices(
  lines: string[],
  notices: SessionBanner["notices"],
  safeWidth: number,
  indent: string,
  theme: ScreenTheme,
): void {
  if (!notices || notices.length === 0) return;
  for (const notice of notices) {
    const clean = sanitizeMultiline(notice.text);
    if (!clean) continue;
    const styled = theme.tone(notice.tone ?? "warning", clean);
    pushWrapped(lines, styled, safeWidth, indent, theme.colorEnabled);
  }
}

function hasVisibleNotices(notices: SessionBanner["notices"]): boolean {
  if (!notices || notices.length === 0) return false;
  return notices.some((notice) => sanitizeMultiline(notice.text).length > 0);
}

/**
 * Compact one-line Penguin identity banner rendered once an actual conversation starts.
 *
 * Preserves tight 80x24 vertical budget while retaining remote warnings, custom Agent names,
 * compact inline setup cues when credentials are missing/unavailable, and explicit notices.
 */
export function renderCompactBanner(
  banner: SessionBanner,
  width: number,
  theme: ScreenTheme,
  copy: ScreenCopy,
): string[] {
  const safeWidth = Math.max(1, width);
  const lines: string[] = [];

  const segments: string[] = [renderBannerTitle(banner.version, theme, copy)];
  const cleanAgent = sanitizeSingleLine(banner.agent);
  const hasCustomAgent = !isDefaultAgent(cleanAgent);
  const remoteConnection =
    banner.remote && banner.connection ? sanitizeSingleLine(banner.connection) : "";

  if (banner.remote) {
    if (hasCustomAgent) {
      segments.push(theme.warning(copy.bannerRemoteTag));
      segments.push(`${theme.dim(copy.bannerAgent)} ${cleanAgent}`);
      if (remoteConnection) {
        segments.push(theme.warning(remoteConnection));
      }
    } else {
      const remoteLabel = remoteConnection
        ? `${copy.bannerRemoteTag} ${remoteConnection}`
        : copy.bannerRemoteTag;
      segments.push(theme.warning(remoteLabel));
    }
  } else if (hasCustomAgent) {
    segments.push(`${theme.dim(copy.bannerAgent)} ${cleanAgent}`);
  }

  if (banner.setup === "missing" || banner.setup === "unavailable") {
    segments.push(theme.warning(compactSetupTag(banner, copy)));
  }

  lines.push(clipToWidth(segments.join("  "), safeWidth, theme.colorEnabled));
  pushNotices(lines, banner.notices, safeWidth, "", theme);
  lines.push("");
  return lines;
}

/**
 * Empty-state Penguin onboarding header with compact pixel-art mark, single actionable setup
 * highlight when credentials or defaults are missing, and a compact discoverable shortcut grid
 * without heavy box borders or duplicated workspace/setup walls.
 */
export function renderWelcomeBanner(
  banner: SessionBanner,
  width: number,
  theme: ScreenTheme,
  copy: ScreenCopy,
): string[] {
  const safeWidth = Math.max(1, width);
  const lines: string[] = [];
  const zh = copy.locale === "zh";

  const cleanAgent = sanitizeSingleLine(banner.agent);
  const hasCustomAgent = !isDefaultAgent(cleanAgent);
  const cleanModel = banner.model ? sanitizeSingleLine(banner.model) : "";
  const remoteConnection =
    banner.remote && banner.connection ? sanitizeSingleLine(banner.connection) : "";
  const hasReady = banner.hasReadyModels === true;

  // Row 0: Penguin title + version (+ remote / custom Agent tags).
  const titleParts: string[] = [renderBannerTitle(banner.version, theme, copy)];
  if (banner.remote) {
    titleParts.push(theme.warning(copy.bannerRemoteTag));
  }
  if (hasCustomAgent) {
    titleParts.push(`${theme.dim(copy.bannerAgent)} ${theme.bold(cleanAgent)}`);
  }
  const titleRow = titleParts.join("  ");

  // Rows 1..3: model or single concise actionable setup hint (no redundant warning headings).
  const metaRows: string[] = [titleRow];
  if (banner.setup === "missing") {
    if (!cleanModel && hasReady) {
      metaRows.push(theme.warningBold(zh ? "未设置默认模型" : "No default model"));
      metaRows.push(
        highlightActionTokens(
          zh ? "使用 /model（Ctrl+L）选择模型" : "Use /model (Ctrl+L) to choose a model",
          theme,
        ),
      );
      metaRows.push(
        highlightActionTokens(
          zh ? "使用 /default 设置 Project 默认模型" : "Use /default to set the Project default",
          theme,
        ),
      );
    } else if (cleanModel) {
      metaRows.push(
        `${theme.warningBold(zh ? "模型未配置" : "Model not configured")}  ${theme.dim(cleanModel)}`,
      );
      metaRows.push(
        highlightActionTokens(
          hasReady
            ? zh
              ? "使用 /model（Ctrl+L）选择，或 /login 添加"
              : "Use /model (Ctrl+L) to choose, or /login to add"
            : zh
              ? "运行 /login 连接模型提供商"
              : "Run /login to connect a provider",
          theme,
        ),
      );
    } else {
      metaRows.push(theme.warningBold(copy.welcomeModelUnset));
      metaRows.push(
        highlightActionTokens(
          zh ? "运行 /login 连接模型提供商" : "Run /login to connect a provider",
          theme,
        ),
      );
    }
  } else if (banner.setup === "unavailable") {
    metaRows.push(
      cleanModel
        ? `${theme.warningBold(copy.welcomeModelUnavailable)}  ${theme.dim(cleanModel)}`
        : theme.warningBold(copy.welcomeModelUnavailable),
    );
    metaRows.push(
      highlightActionTokens(
        hasReady
          ? zh
            ? "使用 /model（Ctrl+L）切换，或 /login 配置"
            : "Use /model (Ctrl+L) to switch, or /login"
          : zh
            ? "运行 /login 配置密钥，或 /model（Ctrl+L）切换"
            : "Run /login to add a key, or /model (Ctrl+L)",
        theme,
      ),
    );
  } else if (cleanModel) {
    metaRows.push(styleModelLabel(cleanModel, theme));
    metaRows.push(theme.dim(copy.welcomeReadyHint));
  } else {
    metaRows.push(theme.dim(copy.welcomeModelUnset));
    metaRows.push(theme.dim(copy.welcomeReadyHint));
  }

  if (remoteConnection) {
    metaRows.push(theme.warning(remoteConnection));
  }

  const bodyIndent = safeWidth >= 20 ? "  " : "";
  if (safeWidth >= SIDE_BY_SIDE_MIN_WIDTH) {
    const art = renderPenguinArt(theme);
    const gap = safeWidth >= WIDE_ART_GAP_WIDTH ? 3 : 2;
    const gapStr = " ".repeat(gap);
    const rightBudget = Math.max(1, safeWidth - PENGUIN_ART_WIDTH - gap);
    for (let i = 0; i < art.length; i += 1) {
      const right = metaRows[i];
      if (right && right.length > 0) {
        const clipped = clipToWidth(right, rightBudget, theme.colorEnabled);
        lines.push(`${art[i]!}${gapStr}${clipped}`);
      } else {
        lines.push(art[i]!.trimEnd());
      }
    }
    for (let i = art.length; i < metaRows.length; i += 1) {
      pushWrapped(lines, metaRows[i]!, safeWidth, bodyIndent, theme.colorEnabled);
    }
  } else {
    lines.push(clipToWidth(metaRows[0]!, safeWidth, theme.colorEnabled));
    for (let i = 1; i < metaRows.length; i += 1) {
      pushWrapped(lines, metaRows[i]!, safeWidth, "", theme.colorEnabled);
    }
  }

  if (hasVisibleNotices(banner.notices)) {
    pushNotices(lines, banner.notices, safeWidth, bodyIndent, theme);
  }

  // Compact essential shortcuts in 1-2 balanced rows (ruled by space, zero middle dots).
  const shortcutItems = buildShortcutItems(banner, cleanModel, copy);
  if (shortcutItems.length > 0) {
    lines.push("");
    const guideIndent = safeWidth >= 30 ? "  " : "";
    lines.push(...renderShortcutGrid(shortcutItems, safeWidth, guideIndent, theme));
  }

  lines.push("");
  return lines;
}
