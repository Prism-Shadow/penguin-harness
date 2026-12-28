/**
 * Three reference tables of what to know before relying on the product. The rows are places of the
 * map, the values are read from the code; here is only what no place says: which concern a default
 * belongs to, and who compares a version and how it is written.
 */
import type { MapNode, Text } from "../../../../docs/map/src/types";
import type { TableName } from "./address";
import type { NodeIndex } from "./data";
import { grouped } from "./wiring";

const t = (zh: string, en: string): Text => ({ zh, en });

/** The heads of the tables. */
export const RULE_WORDS = {
  version: t("版本号", "Version of"),
  comparedBy: t("谁会比较它", "Who compares it"),
  form: t("写法", "Form"),
  example: t("例子", "Example"),
  none: t("无", "None"),
  docs: t("文档", "Documents"),
  contents: t("写什么", "What is in it"),
  place: t("在哪里", "Where it is"),
};

/** What each table is about: the places, and the jobs of a release (release.ts). */
const PLACES: Readonly<Record<TableName, readonly string[]>> = {
  defaults: ["rules/defaults"],
  versions: ["rules/versions", "rules/release", "release:"],
  docs: ["rules/docs"],
};

/** The table a place is told in. */
export const tableOf = (id: string | null): TableName | undefined =>
  (Object.keys(PLACES) as TableName[]).find((name) =>
    PLACES[name].some((place) => id?.startsWith(place)),
  );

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

/** The defaults whose first value answers their name; beside any other name it would mislead. */
const ANSWERED = new Set(
  defaults("context", "output", "approvals", "network", "updates", "waiting", "uploads"),
);

/** Today's value of a default, to stand beside its name. */
export function valueBeside(node: MapNode | undefined, locale: "zh" | "en"): string | undefined {
  if (!node || !ANSWERED.has(node.id)) return undefined;
  return node.facts?.[0]?.value[locale].replace(/\d{5,}/, (digits) => grouped(Number(digits)));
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

/** Named by whom they are for. */
export const DOC_KINDS = ["rules/docs/people", "rules/docs/contributors", "rules/docs/runtime"];
