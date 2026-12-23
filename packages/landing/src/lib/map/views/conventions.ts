/**
 * The Conventions view: three reference tables. The rows are places of the map, the values are
 * read from the code; here is only what no place says: which concern a default belongs to, and
 * who compares a version and how it is written.
 */
import type { MapNode, Text } from "../../../../../docs/map/src/types";
import type { NodeIndex, ViewData } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });

/** The heads of the tables. */
export const RULE_WORDS = {
  setting: t("默认情况", "By default"),
  value: t("现在的值", "Value today"),
  why: t("为什么要留意", "Why it matters"),
  where: t("在哪里改", "Where to change it"),
  version: t("版本号", "Version of"),
  comparedBy: t("谁会比较它", "Who compares it"),
  form: t("写法", "Form"),
  example: t("例子", "Example"),
  /** Before the pages of the documentation, for a default that no setting changes. */
  see: t("见文档：", "In the docs: "),
  none: t("无", "None"),
  docs: t("文档", "Documents"),
  reader: t("给谁看", "For whom"),
  contents: t("写什么", "What is in it"),
  place: t("在哪里", "Where it is"),
};

export interface DefaultGroup {
  id: string;
  title: Text;
  ids: string[];
}

const DEFAULTS = "rules/defaults";
const defaults = (...names: string[]) => names.map((name) => `${DEFAULTS}/${name}`);

const GROUPS: DefaultGroup[] = [
  {
    id: "money",
    title: t("会花钱", "Costs money"),
    ids: defaults("spending", "context", "output", "subagents", "prices"),
  },
  {
    id: "access",
    title: t("放开权限", "Opens access"),
    ids: defaults(
      "approvals",
      "sandbox",
      "network",
      "keys",
      "remote-control",
      "agent-api",
      "first-sign-in",
    ),
  },
  {
    id: "loss",
    title: t("会丢数据", "Loses data"),
    ids: defaults("traces", "images", "desktop"),
  },
  { id: "other", title: t("其他", "Other"), ids: defaults("updates", "existing-agents") },
];

/** The defaults by what is at stake; one nobody sorted yet is with the others. */
export function defaultGroups(nodes: NodeIndex): DefaultGroup[] {
  const sorted = new Set(GROUPS.flatMap(({ ids }) => ids));
  const rest = [...nodes.values()]
    .filter(({ kind, id }) => kind === "default" && !sorted.has(id))
    .map(({ id }) => id);
  return GROUPS.map((group) => ({
    ...group,
    ids: [...group.ids, ...(group.id === "other" ? rest : [])].filter((id) => nodes.has(id)),
  }));
}

const WHERE = { zh: "在哪里改：", en: "Where to change it: " };

/** What a default's own text says about changing it, or null when it says nothing. */
export function whereToChange(node: MapNode, locale: "zh" | "en"): string | null {
  const paragraph = node.more?.[locale]
    .split(/\n{2,}/)
    .find((part) => part.startsWith(WHERE[locale]));
  if (!paragraph) return null;
  const text = paragraph.slice(WHERE[locale].length);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface VersionRow {
  id: string;
  comparedBy: Text;
  form: Text;
}

const versions = (name: string, comparedBy: Text, form: Text): VersionRow => ({
  id: `rules/versions/${name}`,
  comparedBy,
  form,
});

const DOTTED = t("主.次.修订", "major.minor.patch");

/** The rule the forms below follow. */
export const VERSION_RULE = "rules/versions/one-rule";
export const VERSIONS: VersionRow[] = [
  versions("release", t("安装程序和更新检查", "The installers and the update check"), DOTTED),
  versions("plugins", t("插件市场和 npm", "The plugin market and npm"), DOTTED),
  versions(
    "content",
    t("装着它的 Agent", "The Agent that holds a copy"),
    t("年.月.日.序号", "YYYY.MM.DD.N"),
  ),
  versions(
    "kernel",
    t("创建得更早的 Agent", "Agents created earlier"),
    t("年-月-日", "YYYY-MM-DD"),
  ),
  versions(
    "agent-state",
    t("同一个 Agent 的前后版本", "The same Agent, before and after"),
    t("整数", "Whole number"),
  ),
  versions(
    "formats",
    t("读取文件或消息的程序", "The program that reads it"),
    t("整数", "Whole number"),
  ),
];

export interface DocRow {
  id: string;
  reader: Text;
}
export const DOC_KINDS: DocRow[] = [
  { id: "rules/docs/people", reader: t("使用者和开发者", "Users and developers") },
  {
    id: "rules/docs/contributors",
    reader: t("编码 Agent 和贡献者", "Coding agents, contributors"),
  },
  { id: "rules/docs/runtime", reader: t("运行中的 Agent", "The running Agent") },
];

export const conventions: ViewData = {
  places: (nodes) => [
    "rules",
    DEFAULTS,
    ...defaultGroups(nodes).flatMap(({ ids }) => ids),
    "rules/versions",
    VERSION_RULE,
    ...VERSIONS.map(({ id }) => id),
    "rules/docs",
    ...DOC_KINDS.map(({ id }) => id),
  ],
};
