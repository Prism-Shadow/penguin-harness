/**
 * The map as one Markdown text for an Agent that explains to its user how these repositories are
 * maintained: what each is for, where a change belongs, what to read and which rule to keep before
 * it, how to try it after. Written from the same data as the page, so neither can say what the
 * other does not.
 */
import { PRINCIPLE_GROUP } from "./decisions";
import { THIS_REPOSITORY } from "./extract/repositories";
import { COMPONENT_GROUPS, READERS, SHIPPED_GROUPS } from "./types";
import type { Atlas, LegendEntry, LegendId, MapNode, Measure, Text, Tree } from "./types";
import { walkPrompt } from "./walk-prompt";

export type MapLocale = keyof Text;

const SITE = "https://penguin.ooo";
const GITHUB = "https://github.com/Prism-Shadow/penguin-harness";
const OWN_FILES = `${GITHUB}/blob/main/`;

const WORDS = {
  zh: {
    title: "PenguinHarness 技术全览图",
    intro: (version: string, commit: string) =>
      `由代码自动生成，对应版本 ${version}${commit && `（提交 ${commit}）`}。没有写明仓库的路径都相对 ${GITHUB} 的根目录。给人看的页面：${SITE}/map/`,
    repositories: "仓库",
    repositoriesIntro: "一样东西该放进哪个仓库，看「放什么」。",
    accepts: "放什么",
    relations: "仓库之间",
    folders: "文件夹",
    reaches: "改动怎样到用户手里",
    read: "先读",
    trees: "四棵树",
    treesIntro:
      "数字越大，Agent 用到它时要读的越多；这些都是用到才读，不常驻上下文。上一级的数字包含它自己和全部下级。",
    files: "项目代码：每个文件夹的代码行数，不算空行和测试",
    disk: (day: string) =>
      `数据文件：\`~/.penguin/data\` 占用的磁盘空间，在 ${day} 用一份只聊过一次的新安装量出；0 表示用到才会有`,
    cli: "CLI：每条命令的 `--help` 输出多少字符，含下级命令",
    skills: "Skill：每份 `SKILL.md` 正文与默认系统提示词各多少字符",
    principles: "原则",
    components: "组件",
    componentsIntro: "「代码」的行数只算归这个组件所有的部分，不算测试；路径从大到小，只列前几个。",
    rule: "原则",
    code: "代码",
    lines: (n: string) => `${n} 行`,
    more: (n: number) => `，另有 ${n} 处`,
    commands: "命令",
    data: "数据",
    elsewhere: "另有一部分在",
    checklist: "每个组件的三份文档",
    checklistHead: ["组件", "用户文档", "Agent 使用文档", "Agent 开发文档", "改完用哪个场景检验"],
    downloads: "外部下载",
    downloadsIntro:
      "每一项都应默认带国内镜像，原始地址不可用时自动切换。新增下载时照此实现，并登记到 `packages/docs/map/content/downloads.ts`。",
    downloadsHead: ["下载", "原始来源", "默认带镜像", "自动切换"],
    shipped: "官方插件",
    shippedIntro:
      "以下插件随安装一起提供，按生效的位置分组；每个插件列在适合的第一组；系统 Agent 列出它的全部应用，因此任务管理器出现两次。其他插件都从插件市场下载。",
    shippedGroups: {
      "default-agent": [
        "默认 Agent",
        "创建时自动安装；卡片写明 `preinstall: true` 的，也在每个 Project 中运行",
      ],
      "system-agent": ["系统 Agent", "它的应用，在应用中心打开"],
      "support-agent": ["问答助手", "只安装在回答产品问题的 Agent 上"],
      "every-project": ["每个 Project", "创建时自动启用，不安装到 Agent"],
      "on-demand": ["按需启用", "已在本机，由用户安装或选用"],
    },
    yes: "有",
    none: "没有",
    noScenario: "没有，跑上一列文件里写的测试",
    scenarios: "场景",
    scenariosIntro:
      "用来检验改动：把 Prompt 交给一个能操作浏览器的 Agent，它像用户一样在界面上走完。目标都是质量更好、成本更低、速度更快。",
    route: "经过",
    prompt: "Prompt",
    test: "每晚的测试",
    numbers: "各版本的数字",
    unmeasured: "未测",
    measure: (m: Measure, percent: number, usd: string) =>
      `${m.version} 走通 ${percent}%、${usd} 美元、${Math.round(m.seconds)} 秒`,
    measured: (model: string) => `数字由 ${model} 跑出，取每个版本各次的中间值，花费按标价计。`,
    setup: "搭建开发环境",
    setupIntro: "用户想动手时，照这段做：",
    rules: "默认值、版本与发布",
    colon: "：",
    comma: "，",
    semicolon: "；",
    behind: (text: string) => `（${text}）`,
  },
  en: {
    title: "PenguinHarness technical map",
    intro: (version: string, commit: string) =>
      `Generated from the code, version ${version}${commit && ` (commit ${commit})`}. A path without a repository is relative to the root of ${GITHUB}. The page for people: ${SITE}/map/`,
    repositories: "Repositories",
    repositoriesIntro: '"Put here" says which repository a thing belongs in.',
    accepts: "Put here",
    relations: "Between them",
    folders: "Folders",
    reaches: "How a change reaches people",
    read: "Read first",
    trees: "Four trees",
    treesIntro:
      "The larger the number, the more an Agent reads when it needs that entry; none of it is always in its context. An entry counts itself and all below it.",
    files: "Project code: lines of each folder, without blank lines and tests",
    disk: (day: string) =>
      `Data files: disk space of \`~/.penguin/data\`, measured on ${day} in a new installation after one conversation; 0 fills with use`,
    cli: "CLI: characters each command's `--help` prints, its subcommands included",
    skills:
      "Skills: characters of each `SKILL.md`, without its head, and of the default system prompt",
    principles: "Principles",
    components: "Components",
    componentsIntro:
      "The lines of code are those that belong to the component alone, without tests; its paths stand largest first, and only the first few.",
    rule: "Principle",
    code: "Code",
    lines: (n: string) => `${n} lines`,
    more: (n: number) => `, and ${n} more`,
    commands: "Commands",
    data: "Data",
    elsewhere: "Also in",
    checklist: "The three documents of each component",
    checklistHead: [
      "Component",
      "User docs",
      "Agent usage docs",
      "Agent development docs",
      "Scenario to check a change with",
    ],
    downloads: "Downloads from outside",
    downloadsIntro:
      "Each should have a mirror in China by default and go there by itself when the original address does not answer. Build a new one that way, and list it in `packages/docs/map/content/downloads.ts`.",
    downloadsHead: ["Download", "Original source", "Mirror by default", "Switches by itself"],
    shipped: "Official plugins",
    shippedIntro:
      "These come with an installation, by where they take effect. Each stands in the first group it fits; the system Agent lists all its apps, so Task Manager appears twice. All others are downloaded from the plugin market.",
    shippedGroups: {
      "default-agent": [
        "Default Agent",
        "installed when it is created; one whose card says `preinstall: true` also runs in every Project",
      ],
      "system-agent": ["System Agent", "its apps, opened from the App Center"],
      "support-agent": [
        "Support Agent",
        "only on the Agent that answers questions about the product",
      ],
      "every-project": ["Every Project", "switched on when it is created, installed on no Agent"],
      "on-demand": ["On demand", "on the computer already, installed or chosen by a person"],
    },
    yes: "yes",
    none: "none",
    noScenario: "none, run the tests that file names",
    scenarios: "Scenarios",
    scenariosIntro:
      "To try a change, hand a prompt to an Agent that can work a browser; it walks the scenario on screen as a user would. The aim is always better quality, lower cost and more speed.",
    route: "Passes",
    prompt: "Prompt",
    test: "Nightly test",
    numbers: "Numbers by version",
    unmeasured: "not measured",
    measure: (m: Measure, percent: number, usd: string) =>
      `${m.version} ${percent}% of the steps worked, $${usd}, ${Math.round(m.seconds)} seconds`,
    measured: (model: string) =>
      `Measured with ${model}, the middle run of each version, at the list price.`,
    setup: "Set up a development environment",
    setupIntro: "When the user wants to start, follow this:",
    rules: "Defaults, versions and releases",
    colon: ": ",
    comma: ", ",
    semicolon: "; ",
    behind: (text: string) => ` (${text})`,
  },
} as const;

/** The largest paths of a component: the rest is near them. */
const PATHS = 5;
/** Groups of `rules` that say what a maintainer has to know. */
const RULE_GROUPS = ["rules/defaults", "rules/versions", "rules/release"];

const grouped = (n: number) => n.toLocaleString("en-US");
const quote = (text: string) =>
  text
    .split("\n")
    .map((line) => (line === "" ? ">" : `> ${line}`))
    .join("\n");

/** `0`, `640 B`, `12.3 KB`, `1.2 MB`. */
export function diskSpace(bytes: number): string {
  if (bytes < 1_000) return bytes === 0 ? "0" : `${bytes} B`;
  const [value, unit] = bytes < 999_500 ? [bytes / 1_000, "KB"] : [bytes / 1_000_000, "MB"];
  return `${value < 99.95 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${unit}`;
}

export function mapMarkdown(atlas: Atlas, locale: MapLocale): string {
  const words = WORDS[locale];
  const say = (text: Text) => text[locale];
  const byId = new Map(atlas.nodes.map((node) => [node.id, node]));
  const below = (id: string) => atlas.nodes.filter((node) => node.parent === id);
  const code = (names: readonly string[]) => names.map((name) => `\`${name}\``).join(words.comma);
  /** A few words, or the whole sentence without its full stop. */
  const brief = (node: MapNode) => say(node.note ?? node.line).replace(/[。.]$/, "");
  const legend = (id: LegendId) => atlas.legends.find((item) => item.id === id)!;

  const out: string[] = [];
  const section = (depth: 2 | 3, title: string, ...lines: string[]) =>
    out.push("", `${"#".repeat(depth)} ${title}`, "", ...lines);
  /** Lines below an item: only those that have something to say. */
  const facts = (list: readonly [label: string, value: string | undefined][]) => {
    for (const [label, value] of list) if (value) out.push(`  - ${label}${words.colon}${value}`);
  };

  out.push(`# ${words.title}`, "", words.intro(atlas.version, atlas.commit.slice(0, 9)));

  section(2, words.repositories, words.repositoriesIntro, "");
  for (const node of below("repositories")) {
    const guide = atlas.repositories?.guides.find((item) => item.id === node.id);
    out.push(`- **${say(node.title)}**${words.colon}${say(node.line)}`);
    if (guide === undefined) continue;
    const documents = [
      ...guide.skills.map(({ path, github }) => ({ path: `${path}/SKILL.md`, github })),
      ...guide.docs,
    ].map(({ path, github }) => (github ? `https://github.com/${github}/blob/main/${path}` : path));
    facts([
      [words.accepts, guide.accepts.map(say).join(words.comma)],
      [
        words.folders,
        // The tree of files says more of this one.
        node.id === THIS_REPOSITORY
          ? undefined
          : guide.folders.map(({ path, note }) => `\`${path}\` ${say(note)}`).join(words.semicolon),
      ],
      [words.read, code(documents)],
      [words.reaches, say(guide.reaches)],
    ]);
  }

  const relations = atlas.repositories?.relations.map(
    ({ from, to, label }) =>
      `${say(byId.get(from)!.title)} → ${say(byId.get(to)!.title)}${words.behind(say(label))}`,
  );
  if (relations?.length)
    out.push("", `${words.relations}${words.colon}${relations.join(words.semicolon)}`);

  section(2, words.trees, words.treesIntro);
  /** `add 120, plugin 900 (add 300, rm 200)` */
  const inline = (entries: readonly LegendEntry[]): string =>
    entries
      .map(
        ({ name, size, children }) =>
          `${name} ${grouped(size)}${children ? words.behind(inline(children)) : ""}`,
      )
      .join(words.comma);
  const named = ({ title }: LegendEntry, name: string) => (title ? say(title) : `\`${name}\``);
  const listed = (id: LegendId, name: (entry: LegendEntry) => string, open = false) => {
    for (const entry of legend(id).entries) {
      const place = byId.get(entry.id);
      const note = place ? words.behind(brief(place)) : "";
      const { children = [] } = entry;
      const inside = children.length > 0 && !open ? words.colon + inline(children) : "";
      out.push(`- ${named(entry, name(entry))} ${grouped(entry.size)}${note}${inside}`);
      if (!open) continue;
      for (const child of children) {
        const about = byId.get(child.id);
        out.push(
          `  - ${named(child, child.name)} ${grouped(child.size)}${about ? words.behind(brief(about)) : ""}`,
        );
      }
    }
  };
  const total = (id: LegendId) => words.behind(grouped(legend(id).total));
  section(3, `${words.files}${total("files")}`);
  listed("files", ({ name }) => name, true);
  section(
    3,
    `${words.disk(legend("data").measured!)}${words.behind(diskSpace(legend("data").total))}`,
  );
  const stored = (entries: readonly LegendEntry[], depth: string) => {
    for (const { id, name, size, children = [] } of entries) {
      const place = byId.get(id);
      out.push(
        `${depth}- \`${name}\` ${diskSpace(size)}${place ? words.behind(brief(place)) : ""}`,
      );
      stored(children, `${depth}  `);
    }
  };
  stored(legend("data").entries, "");
  section(3, `${words.cli}${total("cli")}`);
  listed("cli", ({ name }) => `penguin ${name}`);
  section(3, `${words.skills}${total("skills")}`);
  listed("skills", ({ name }) => name, true);

  // The ones for every change in full; of the others, enough to know which one to look up.
  const principles = [...below(PRINCIPLE_GROUP)].sort((a, b) => a.weight - b.weight);
  section(
    2,
    words.principles,
    ...principles.map(({ title, line, more, weight }) => {
      const why = more && weight === 1 ? ` ${say(more).replace(/\n+/g, " ")}` : "";
      return `- **${say(title)}**${words.colon}${say(line)}${why}`;
    }),
  );

  /** Where the component's wires end in a tree: by the names on the way there. */
  const wired = (id: string, tree: Tree["id"], join: string): string[] => {
    const names = new Map<string, string>();
    const name = (entries: Tree["entries"], above: string) => {
      for (const entry of entries) {
        names.set(entry.id, above + entry.name);
        name(entry.children ?? [], above + entry.name + join);
      }
    };
    name(atlas.trees.find((item) => item.id === tree)?.entries ?? [], "");
    return atlas.wires.flatMap(({ feature, entry }) =>
      feature === id ? (names.get(entry) ?? []) : [],
    );
  };
  section(2, words.components, words.componentsIntro);
  const components = COMPONENT_GROUPS.map((id) => ({ group: byId.get(id), inside: below(id) }));
  for (const { group, inside } of components) {
    if (group === undefined) continue;
    section(3, say(group.title));
    for (const node of inside) {
      const print = atlas.footprints[node.id]!;
      const paths = print.code.map(({ path }) => path);
      const others = atlas.elsewhere[node.id] ?? [];
      out.push(`- **${say(node.title)}**${words.colon}${say(node.line)}`);
      facts([
        [words.rule, print.principle && say(print.principle)],
        [
          `${words.code}${words.behind(words.lines(grouped(print.lines)))}`,
          paths.length > 0
            ? code(paths.slice(0, PATHS)) +
              (paths.length > PATHS ? words.more(paths.length - PATHS) : "")
            : undefined,
        ],
        [words.elsewhere, others.map((id) => say(byId.get(id)!.title)).join(words.comma)],
        [words.commands, code(wired(node.id, "cli", " ").map((name) => `penguin ${name}`))],
        [words.data, code(wired(node.id, "data", ""))],
      ]);
    }
  }

  const scenarios = atlas.nodes.filter(({ walk }) => walk !== undefined);
  section(3, words.checklist);
  const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  out.push(row(words.checklistHead), row(words.checklistHead.map(() => "---")));
  for (const node of components.flatMap(({ inside }) => inside))
    out.push(
      row([
        say(node.title),
        ...READERS.map((reader) => {
          const document = atlas.checklist[node.id]![reader];
          if (document === null) return words.none;
          const href = say(document.href);
          return href.startsWith(OWN_FILES)
            ? `\`${href.slice(OWN_FILES.length)}\``
            : `[${say(document.title)}](${href.startsWith("/") ? SITE + href : href})`;
        }),
        scenarios
          .filter(({ walk }) => walk!.route.includes(node.id))
          .map(({ title }) => say(title))
          .join(words.semicolon) || words.noScenario,
      ]),
    );

  if (atlas.downloads.length > 0) {
    section(3, words.downloads, words.downloadsIntro, "");
    out.push(row(words.downloadsHead), row(words.downloadsHead.map(() => "---")));
    const proof = (href: string | null) => (href ? `[${words.yes}](${href})` : words.none);
    for (const { title, origin, mirror, fallback } of atlas.downloads)
      out.push(row([say(title), say(origin), proof(mirror), proof(fallback)]));
  }

  section(2, words.shipped, words.shippedIntro, "");
  for (const group of SHIPPED_GROUPS) {
    const [name, meaning] = words.shippedGroups[group];
    const titles = atlas.shipped[group].map(({ title }) => say(title));
    out.push(`- **${name}**${words.behind(meaning)}${words.colon}${titles.join(words.comma)}`);
  }

  const { measurement } = atlas;
  section(
    2,
    words.scenarios,
    `${words.scenariosIntro}${measurement ? ` ${words.measured(measurement.model)}` : ""}`,
    "",
  );
  const numbers = (measure: Measure) =>
    words.measure(
      measure,
      Math.round(100 * measure.quality),
      String(Number(measure.usd.toFixed(4))),
    );
  for (const node of scenarios) {
    const { route, test, measured } = node.walk!;
    out.push(`### ${say(node.title)}`, "", say(node.line), "");
    const said: [string, string][] = [
      [words.route, route.map((id) => say(byId.get(id)!.title)).join(" → ")],
      [words.numbers, measured?.map(numbers).join(words.semicolon) ?? words.unmeasured],
      [words.test, `\`${test}\``],
    ];
    for (const [label, value] of said) out.push(`- ${label}${words.colon}${value}`);
    out.push(`- ${words.prompt}${words.colon}`.trimEnd(), "");
    out.push(quote(walkPrompt(node.title, node.walk!, locale)), "");
  }

  if (atlas.repositories)
    section(2, words.setup, words.setupIntro, "", quote(say(atlas.repositories.setupPrompt)));

  section(2, words.rules);
  for (const id of RULE_GROUPS) {
    const group = byId.get(id);
    if (group === undefined) continue;
    section(3, say(group.title));
    for (const node of below(id)) {
      const values = (node.facts ?? [])
        .map(({ label, value }) => `${say(label)} ${say(value)}`)
        .join(words.semicolon);
      out.push(
        `- **${say(node.title)}**${words.colon}${say(node.line)}${values && words.behind(values)}`,
      );
    }
  }
  return `${out.join("\n").replace(/\n{3,}/g, "\n\n")}\n`;
}
