import type { ScreenLocale } from "./types.js";

export type ReadOnlyToolKind = "read" | "list" | "search";

export interface ToolGroupCopy {
  readonly locale: ScreenLocale;
  readonly headerPrefix: string;
  readonly countSeparator: string;
  readonly targetSeparator: string;
  readonly countLabel: (kind: ReadOnlyToolKind, count: number) => string;
  readonly rowVerb: (kind: ReadOnlyToolKind) => string;
  readonly moreSuffix: (remaining: number) => string;
}

const EN = { read: "Read", list: "List", search: "Search" } as const;
const ZH = { read: "读取", list: "列出", search: "搜索" } as const;
const COPY: Record<ScreenLocale, ToolGroupCopy> = {
  en: {
    locale: "en",
    headerPrefix: "Explored",
    countSeparator: ", ",
    targetSeparator: ", ",
    countLabel: (k, n) => `${n} ${k}${n === 1 ? "" : k === "search" ? "es" : "s"}`,
    rowVerb: (k) => EN[k],
    moreSuffix: (n) => ` (+${n} more)`,
  },
  zh: {
    locale: "zh",
    headerPrefix: "已探索",
    countSeparator: "、",
    targetSeparator: "、",
    countLabel: (k, n) => `${n} 次${ZH[k]}`,
    rowVerb: (k) => ZH[k],
    moreSuffix: (n) => `（另有 ${n} 项）`,
  },
};

export const getToolGroupCopy = (locale: ScreenLocale): ToolGroupCopy =>
  locale === "zh" ? COPY.zh : COPY.en;
