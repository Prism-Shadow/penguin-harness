/**
 * The whole map as one Markdown text, for an Agent to read before it works with PenguinHarness or on
 * its code: every place of the page in the page's order, with the files, commands and Skills behind
 * it. Written from the same data as the page, so neither can say what the other does not.
 */
import type { Atlas, Footprint, Guide, MapNode, Text } from "./types";

export type MapLocale = keyof Text;

const SITE = "https://penguin.ooo";
const GITHUB = "https://github.com/Prism-Shadow/penguin-harness";

const WORDS = {
  zh: {
    title: "PenguinHarness 技术全览图",
    intro: (version: string, commit: string) =>
      `由代码自动生成，对应版本 ${version}${commit && `（提交 ${commit}）`}。文中的路径都相对仓库 ${GITHUB} 的根目录。给人看的页面：${SITE}/map/`,
    person: "人怎么用",
    agent: "Agent 怎么用",
    code: "代码",
    lines: (n: number) => `${n} 行`,
    commands: "命令",
    data: "数据",
    goal: "怎样算好",
    steps: "怎样走",
    missing: "还缺",
    use: "使用它之前读",
    change: "修改它之前读",
    planned: "规划中",
    skill: "开发用的 Skill",
    accepts: "收什么",
    colon: "：",
    comma: "，",
    behind: (text: string) => `（${text}）`,
  },
  en: {
    title: "PenguinHarness technical map",
    intro: (version: string, commit: string) =>
      `Generated from the code, version ${version}${commit && ` (commit ${commit})`}. Paths are relative to the root of ${GITHUB}. The page for people: ${SITE}/map/`,
    person: "A person",
    agent: "An Agent",
    code: "Code",
    lines: (n: number) => `${n} lines`,
    commands: "Commands",
    data: "Data",
    goal: "Good means",
    steps: "The way through",
    missing: "missing",
    use: "Read before using it",
    change: "Read before changing it",
    planned: "planned",
    skill: "Skill to develop with",
    accepts: "Takes",
    colon: ": ",
    comma: ", ",
    behind: (text: string) => ` (${text})`,
  },
} as const;

/** The largest paths of a capability, and the first ones of another place: the rest is near them. */
const CAPABILITY_PATHS = 6;
const PLACE_PATHS = 2;
/** The group whose places are told in full. */
const DESIGNS = "engine/designs";

const quoted = (names: readonly string[], comma: string) =>
  names.map((name) => `\`${name}\``).join(comma);

export function mapMarkdown(atlas: Atlas, locale: MapLocale): string {
  const words = WORDS[locale];
  const children = new Map<string | null, MapNode[]>();
  for (const node of atlas.nodes)
    children.set(node.parent, [...(children.get(node.parent) ?? []), node]);
  const guides = new Map(atlas.repositories?.guides.map((guide) => [guide.id, guide]));
  const fileNames = new Map<string, string>();
  const nameFiles = (entries: Atlas["trees"][number]["entries"], above: string) => {
    for (const { id, name, children: below } of entries) {
      fileNames.set(id, above + name);
      nameFiles(below ?? [], above + name);
    }
  };
  for (const tree of atlas.trees) if (tree.id === "data") nameFiles(tree.entries, "");

  const read = ({ path, href }: Guide) => (path ? `\`${path}\`` : href[locale]);
  const footprint = ({
    lines,
    code,
    commands,
    data,
    usage,
    goal,
    guides: { agent, developer },
  }: Footprint): [string, string][] => [
    ...(goal ? [[words.goal, goal[locale]] as [string, string]] : []),
    [words.person, usage.person[locale]],
    ...(usage.agent ? [[words.agent, usage.agent[locale]] as [string, string]] : []),
    [
      `${words.code}${words.behind(words.lines(lines))}`,
      quoted(
        code.slice(0, CAPABILITY_PATHS).map(({ path }) => path),
        words.comma,
      ),
    ],
    [
      words.commands,
      quoted(
        commands.map((command) => `penguin ${command}`),
        words.comma,
      ),
    ],
    [
      words.data,
      quoted(
        data.flatMap((id) => fileNames.get(id) ?? []),
        words.comma,
      ),
    ],
    [words.use, read(agent)],
    [words.change, read(developer)],
  ];

  /** What a capability, a default and a repository say in lines of their own. */
  const facts = (node: MapNode): [string, string][] => {
    const guide = guides.get(node.id);
    const print = atlas.footprints[node.id];
    const skills = guide?.skills.map(({ path }) => path) ?? [];
    const said: [string, string][] = [
      ...(print ? footprint(print) : []),
      ...(node.kind === "default" ? (node.facts ?? []) : []).map(
        ({ label, value }): [string, string] => [label[locale], value[locale]],
      ),
      [words.goal, node.walk?.goal[locale] ?? ""],
      [
        words.steps,
        (node.walk?.steps ?? [])
          .map(
            ({ do: step, missing }) =>
              step[locale] +
              (missing ? words.behind(`${words.missing}${words.colon}${missing[locale]}`) : ""),
          )
          .join(" → "),
      ],
      [words.accepts, guide?.accepts[locale] ?? ""],
      [words.skill, quoted(skills, words.comma)],
    ];
    return said.filter(([, value]) => value !== "");
  };
  /** Behind the line of any other place: where its code is. */
  const paths = (node: MapNode): string => {
    if (atlas.footprints[node.id] || node.kind === "part" || node.kind === "default") return "";
    const all = [...new Set(node.code?.map(({ path }) => path))].slice(0, PLACE_PATHS);
    return all.length > 0 ? words.behind(quoted(all, words.comma)) : "";
  };

  const out: string[] = [
    `# ${words.title}`,
    "",
    words.intro(atlas.version, atlas.commit.slice(0, 9)),
  ];
  const item = (node: MapNode, depth: number) => {
    const indent = "  ".repeat(depth);
    const planned = node.status === "planned" ? words.behind(words.planned) : "";
    out.push(
      `${indent}- **${node.title[locale]}**${planned}${words.colon}${node.line[locale]}${paths(node)}`,
    );
    for (const [label, value] of facts(node))
      out.push(`${indent}  - ${label}${words.colon}${value}`);
    // A key design is its reasoning and what was measured, which the page draws.
    if (node.parent === DESIGNS)
      out.push(...(node.more?.[locale].split("\n\n") ?? []).map((part) => `${indent}  - ${part}`));
    for (const child of children.get(node.id) ?? []) item(child, depth + 1);
  };
  for (const region of children.get(null) ?? []) {
    out.push("", `## ${region.title[locale]}`, "", region.line[locale]);
    const inside = children.get(region.id) ?? [];
    const loose = inside.filter(({ kind }) => kind !== "group");
    if (loose.length > 0) out.push("");
    for (const node of loose) item(node, 0);
    for (const group of inside.filter(({ kind }) => kind === "group")) {
      out.push("", `### ${group.title[locale]}`, "", group.line[locale], "");
      for (const node of children.get(group.id) ?? []) item(node, 0);
    }
  }
  return `${out.join("\n")}\n`;
}
