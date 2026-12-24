/**
 * How a change reaches a user, as two runs: up to the tag, and from it. A job is a place of the
 * map (`rules/release/…`) or, where no place says it, one of the items below.
 */
import type { CodeRef, Text } from "../../../../docs/map/src/types";
import type { MapItem } from "./items";

const t = (zh: string, en: string): Text => ({ zh, en });
const at = (path: string, zh: string, en: string, symbol?: string): CodeRef => ({
  path,
  role: t(zh, en),
  ...(symbol ? { symbol } : {}),
});

/** What a person does. Everything else runs by itself. */
export const BY_HAND: ReadonlySet<string> = new Set([
  "release:change",
  "release:merge",
  "rules/release/prepare",
  "rules/release/tag",
  "release:update",
]);

export interface ReleaseRun {
  id: string;
  title: Text;
  /** One after the other; the jobs of one step go on at the same time. */
  steps: string[][];
}

export const RELEASE_RUNS: ReleaseRun[] = [
  {
    id: "to-tag",
    title: t("从改动到标签", "From a change to the tag"),
    steps: [
      ["release:change"],
      ["release:ci"],
      ["release:merge"],
      ["rules/release/prepare", "rules/release/site", "rules/release/nightly"],
      ["rules/release/rehearse"],
      ["rules/release/tag"],
    ],
  },
  {
    id: "to-users",
    title: t("从标签到用户", "From the tag to users"),
    steps: [
      ["rules/release/validate", "release:native"],
      ["rules/release/desktop"],
      ["rules/release/page", "rules/release/npm"],
      ["rules/release/mirror", "rules/release/docker", "release:own-plugins"],
      ["release:update", "engine/update"],
    ],
  },
];

/** The jobs that are no place of the map, for the panel. */
export const RELEASE_ITEMS: Record<string, MapItem> = {
  "release:change": {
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
  "release:ci": {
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
  "release:merge": {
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
  "release:native": {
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
  "release:own-plugins": {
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
  "release:update": {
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
};
