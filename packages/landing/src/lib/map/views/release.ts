/**
 * The Release view: how a change reaches a user, as GitHub draws a workflow run. Two runs make
 * the way, one up to the tag and one from it; a job is a place of the map (`rules/release/…`) or,
 * where no place says it, one of the items below. The arrows are the order of the work, and in the
 * second run the `needs` of release.yml.
 */
import type { CodeRef, Text } from "../../../../../docs/map/src/types";
import { VERSIONS } from "./conventions";
import type { ViewData } from "./types";

const t = (zh: string, en: string): Text => ({ zh, en });
const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

export interface JobCard {
  /** Jobs that wait for the same ones and are waited for by the same share a card, as on GitHub. */
  jobs: string[];
  /** From 1, from the left; and from 1, from the top. */
  column: number;
  row: number;
}

export interface Run {
  id: string;
  title: Text;
  /** The workflow files, and what starts them, as GitHub writes both over a run. */
  files: string[];
  on: string;
  columns: number;
  /** In the order they are read: down a phone, and with the Tab key. */
  cards: JobCard[];
  needs: [from: string, to: string][];
  planned?: boolean;
}

/** The view's own words. */
export const RELEASE_WORDS = {
  byHand: t("人来做", "Done by a person"),
  auto: t("自动完成", "Runs by itself"),
  versions: t("路上会遇到的版本号", "The version numbers on the way"),
};

/** What a person does. Everything else runs by itself. */
export const BY_HAND: ReadonlySet<string> = new Set([
  "release:change",
  "release:merge",
  "rules/release/prepare",
  "rules/release/tag",
  "release:rc-tag",
  "release:rc-test",
  "release:update",
]);

const card = (column: number, row: number, ...jobs: string[]): JobCard => ({ column, row, jobs });

export const RUNS: Run[] = [
  {
    id: "to-tag",
    title: t("从改动到标签", "From a change to the tag"),
    files: ["ci.yml", "desktop-build.yml"],
    on: "pull_request, push",
    columns: 6,
    cards: [
      card(1, 1, "release:change"),
      card(2, 1, "release:ci"),
      card(3, 1, "release:merge"),
      card(4, 2, "rules/release/site", "rules/release/nightly"),
      card(4, 1, "rules/release/prepare"),
      card(5, 1, "rules/release/rehearse"),
      card(6, 1, "rules/release/tag"),
    ],
    needs: [
      ["release:change", "release:ci"],
      ["release:ci", "release:merge"],
      ["release:merge", "rules/release/prepare"],
      ["release:merge", "rules/release/site"],
      ["rules/release/prepare", "rules/release/rehearse"],
      ["rules/release/rehearse", "rules/release/tag"],
    ],
  },
  {
    id: "to-users",
    title: t("从标签到用户", "From the tag to users"),
    files: ["release.yml"],
    on: "push: tags v*",
    columns: 5,
    cards: [
      card(1, 1, "rules/release/validate"),
      card(1, 2, "release:native"),
      card(2, 1, "rules/release/desktop"),
      card(3, 1, "rules/release/page"),
      card(3, 2, "rules/release/npm"),
      card(4, 1, "rules/release/mirror", "rules/release/docker", "release:own-plugins"),
      card(5, 1, "release:update", "engine/update"),
    ],
    needs: [
      ["rules/release/validate", "rules/release/desktop"],
      ["rules/release/desktop", "rules/release/page"],
      ["release:native", "rules/release/page"],
      ["rules/release/validate", "rules/release/npm"],
      ["release:native", "rules/release/npm"],
      ["rules/release/page", "rules/release/mirror"],
      ["rules/release/page", "rules/release/docker"],
      ["rules/release/page", "release:own-plugins"],
      ["rules/release/mirror", "release:update"],
    ],
  },
  {
    id: "candidate",
    title: t("候选版，只给测试的人", "A candidate, for testers only"),
    files: ["release.yml"],
    on: "push: tags v*-rc.*",
    columns: 5,
    planned: true,
    cards: [
      card(1, 1, "release:rc-tag"),
      card(2, 1, "release:rc-builds"),
      card(3, 1, "release:rc-page", "release:rc-npm"),
      card(4, 1, "release:rc-test"),
    ],
    needs: [
      ["release:rc-tag", "release:rc-builds"],
      ["release:rc-builds", "release:rc-page"],
      ["release:rc-page", "release:rc-test"],
    ],
  },
];

const RELEASE_YML = ".github/workflows/release.yml";

/** The jobs that are no place of the map, for the panel. */
const ITEMS: ViewData["items"] = {
  change: {
    title: t("改动", "The change"),
    line: t("人：改代码，同时写好更新日志。", "A person: the code, and its changelog entry."),
    more: t(
      "一次改动一个分支、一个 PR。更新日志随改动一起写，中英文各一份，先放在 `changelog/unreleased/`，发布时整个目录改名为新版本号。",
      "One branch and one pull request per change. The changelog entry comes with it, in Chinese and in English, and waits in `changelog/unreleased/` until a release takes the folder.",
    ),
    code: [
      at(".github/CONTRIBUTING.md", "贡献指南", "The contributing guide"),
      at("changelog/README.md", "更新日志怎样写", "How to write an entry"),
    ],
    places: ["rules/docs/contributors", "repositories/penguin-harness"],
  },
  ci: {
    title: t("CI 检查", "CI"),
    line: t(
      "自动：格式、类型、测试和安装，只在 Linux 上。",
      "Automatic: style, types, tests, packaging, on Linux only.",
    ),
    more: t(
      "只检查改动影响到的部分。macOS 和 Windows 不在每个 PR 上测，由每晚检查和发布前的完整测试负责。",
      "Only what the change touches is checked. macOS and Windows are left to the nightly run and to the full tests before a release.",
    ),
    code: [
      at(".github/workflows/ci.yml", "检查的全部步骤", "Every check"),
      at("scripts/ci-plan.mjs", "决定这次要跑哪些", "Decides which ones a change needs"),
    ],
    places: ["rules/release/nightly", "rules/release/validate"],
  },
  merge: {
    title: t("审阅与合并", "Review and merge"),
    line: t(
      "人：至少一人同意，才能合入 main。",
      "A person: main takes it after one approving review.",
    ),
    more: t(
      "一个 PR 合并成一次提交。合入之后网站自动更新，但装好的产品要等下一个发行版。",
      "A pull request lands as one commit. The website follows by itself; an installed product waits for the next release.",
    ),
    code: [at(".github/CONTRIBUTING.md", "合并的条件", "What a merge needs")],
    places: ["rules/release/site"],
  },
  native: {
    title: t("原生部件", "Native parts"),
    line: t(
      "自动：编译终端和版本记录要用的二进制。",
      "Automatic: compiles what terminals and version history need.",
    ),
    more: t(
      "Linux 的终端组件在一个较旧的系统镜像里编译，这样旧一些的 Linux 也能运行。",
      "The Linux terminal part is compiled in an older system image, so that older Linux systems can run it too.",
    ),
    code: [
      at(".github/workflows/linux-pty.yml", "Linux 终端组件", "The Linux terminal part"),
      at(".github/workflows/agent-state-gix.yml", "内置的版本记录", "The built-in version history"),
    ],
    places: ["libraries/terminal", "extensions/plugins/agent-state-gix"],
  },
  "own-plugins": {
    title: t("单独编号的插件", "Plugins with own numbers"),
    line: t(
      "自动：把发布页上的同一份插件包发到 npm。",
      "Automatic: sends npm the very packages on the release page.",
    ),
    more: t(
      "大多数内置插件跟随发行版的版本号，和 CLI 一起发到 npm。自带版本号的插件在这一步单独发出，已发布的版本自动跳过。",
      "Most built-in plugins carry the release's number and reach npm together with the CLI. Those with a number of their own go out here; a version already published is skipped.",
    ),
    code: [
      at("scripts/pack-own-plugins.mjs", "打包这些插件", "Packs them"),
      at(".github/workflows/release.yml", "发布流程", "The release workflow"),
    ],
    places: ["rules/release/npm", "rules/versions/plugins"],
  },
  update: {
    title: t("应用里更新", "Update in the app"),
    line: t(
      "应用发现新版本后提醒你，由你点安装。",
      "The app tells you about it; you decide to install.",
    ),
    more: t(
      "桌面应用、网页版和 `penguin update` 都从发布页或下载镜像得知新版本。不会自动下载。",
      "The desktop app, the Web App and `penguin update` learn of a new version from the release page or the mirror. Nothing is downloaded by itself.",
    ),
    code: [
      at("packages/desktop/src/updater.ts", "桌面应用", "The desktop app"),
      at("packages/server/src/services/update-check-service.ts", "网页版", "The Web App"),
      at("packages/cli/src/commands/update.ts", "命令行", "The CLI"),
    ],
    places: ["rules/defaults/updates", "engine/update", "entrances/cli/update"],
  },
  "rc-tag": {
    planned: true,
    title: t("候选标签", "Candidate tag"),
    line: t(
      "人：在发布分支上打 -rc.1、-rc.2 这样的标签。",
      "A person tags the release branch -rc.1, -rc.2 and so on.",
    ),
    more: t(
      "规划中。候选版有问题就修好再打下一个，正式的版本号不会作废。",
      "Planned. When a candidate has a fault, it is fixed and the next one is tagged; the release's own number is not lost.",
    ),
    places: ["rules/release/prepare", "rules/release/tag"],
  },
  "rc-builds": {
    planned: true,
    title: t("同样的测试与构建", "The same tests and builds"),
    line: t("自动：和正式发布走同一条流水线。", "Automatic: the pipeline a release goes through."),
    code: [at(RELEASE_YML, "同一个文件", "The same file")],
    places: ["rules/release/validate", "rules/release/desktop"],
  },
  "rc-page": {
    planned: true,
    title: t("预发布页", "Pre-release page"),
    line: t("安装包放在 GitHub，标明是预发布。", "Installers on GitHub, marked as a pre-release."),
    more: t(
      "规划中。运行正式版的人不会收到候选版的更新提醒。",
      "Planned. Nobody who runs a release is offered a candidate.",
    ),
    places: ["rules/release/page"],
  },
  "rc-npm": {
    planned: true,
    title: t("npm 的 rc 标签", "npm, under rc"),
    line: t("要指明 rc 才会装到它。", "Installed only by someone who asks for rc."),
    places: ["rules/release/npm"],
  },
  "rc-test": {
    planned: true,
    title: t("试用", "Testers try it"),
    line: t(
      "人：装上候选版，确认没问题再正式发布。",
      "People install it and say whether the release may go out.",
    ),
    places: ["rules/release/tag"],
  },
};

const FRAME = "rules/release";

export const release: ViewData = {
  places: () => [
    FRAME,
    ...RUNS.flatMap(({ cards }) => cards.flatMap(({ jobs }) => jobs)).filter(
      (id) => !id.includes(":"),
    ),
    ...VERSIONS.map(({ id }) => id),
  ],
  items: ITEMS,
  /** What it waits for, and what waits for it. */
  near: (id) =>
    RUNS.flatMap(({ needs }) => needs)
      .filter((need) => need.includes(id))
      .flat(),
};
