#!/usr/bin/env node
/**
 * Fails when a text people read sends them to a page or a card that Settings doesn't have: in the
 * documentation, the plugins' Skills and READMEs, and the texts of the app, the `penguin` command,
 * the desktop shell and the browser extension, in English and in Chinese.
 *
 *   node scripts/check-settings-names.mjs
 *
 * What it refuses:
 * - a direction (`Settings › …`, 「设置 › …」) to anything but one of PAGES;
 * - a page's name from before (RETIRED), wherever it stands;
 * - a name of a page or a card from before with the word for it ("the Users page", 「沙箱卡片」);
 * - "the Settings dialog": Settings is a page of the app;
 * - "in Settings" with no page: a reader has eight to look through, and the option may have left.
 *
 * It doesn't look at what follows a right page (`Settings › Server › …`): the app has no list of a
 * page's rows by the names on screen.
 *
 * A page that is renamed changes PAGES here and its name goes to RETIRED; the Web App's test holds
 * both against the app's own names. What stays on purpose is in ALLOWED, with the reason; an entry
 * that nothing needs any more fails too. Comments in code, tests, change logs and blog posts are
 * not read: they speak of their own time.
 */
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** The pages Settings has, by the names on screen; a member's two shorter ones are their starts. */
export const PAGES = {
  en: [
    "Appearance",
    "Chat & notifications",
    "Keyboard",
    "Account & users",
    "Agent access",
    "Storage & backup",
    "Server",
    "General & updates",
  ],
  zh: [
    "外观",
    "对话与通知",
    "快捷键",
    "账户与用户",
    "Agent 权限",
    "存储与备份",
    "服务端",
    "通用与更新",
  ],
};

/** Names of pages before, which nothing else is called: refused wherever they stand. */
export const RETIRED = {
  en: [
    "Usage & costs",
    "Conversations & storage",
    "Users & organization",
    "Network & limits",
    "Backup & move",
  ],
  zh: ["用量与费用", "对话与存储", "用户与组织", "网络与限制", "备份与迁移", "应用信息"],
};

/** Names of pages and cards before that are ordinary words too: refused with the word for a page. */
export const RETIRED_WORDS = {
  en: [
    "About",
    "Account",
    "Agent sandbox",
    "App info",
    "Chrome extension",
    "Company mode",
    "Computer Use",
    "Developer",
    "General",
    "Keyboard shortcuts",
    "Notifications",
    "Profile",
    "Sandbox",
    "Storage",
    "This device",
    "Upload limits",
    "Users",
  ],
  zh: [
    "Agent 运行沙盒",
    "Agent 运行沙箱",
    "Chrome 扩展",
    "Computer Use",
    "上传限制",
    "个人资料",
    "公司模式",
    "关于",
    "存储空间",
    "开发者",
    "本机",
    "沙盒",
    "沙箱",
    "用户管理",
    "电脑操作",
    "账户",
    "通用",
    "通知",
  ],
};

const DICTIONARY = "packages/web/src/lib/strings";
/** What stays, and why. `file`: a path or its start; `text`: words of the line. */
export const ALLOWED = [
  // The search still finds a page by its name before, and leads to where its settings are.
  ...[...RETIRED.en, ...RETIRED.zh].flatMap((name) =>
    name === "应用信息" ? [] : [{ file: DICTIONARY, text: `itle: "${name}"` }],
  ),
  // The settings page of the documentation speaks of Settings as a whole.
  { file: "packages/docs/content/settings.en.md", text: "The search in Settings" },
  { file: "packages/docs/content/settings.zh.md", text: "不在设置里的选项" },
  // Not Settings: a page of a plugin is told ("通知页面"), and the settings of another product.
  { file: "packages/docs/content/skills.zh.md", text: "用 `penguin:title-row-press` 通知页面" },
  { file: "plugins/use-bento-slides/", text: "under Settings → Skills" },
  // An open fault: the helper this Skill tells of still opens Settings as the dialog it was.
  { file: "plugins/penguin-testing-electron/", text: "Settings dialog" },
  // For who writes the code: what a reader's choice there does to it.
  { file: "library/ui-rules/src/rules/type.ts", text: "in Settings" },
  // What a released version was called then.
  { file: "packages/web/src/lib/release-notes-data.ts", text: "「存储空间」页显示数据占用情况" },
  {
    file: "packages/web/src/lib/release-notes-data.ts",
    text: "the Storage page shows what the data",
  },
  { file: "packages/web/src/lib/release-notes-data.ts", text: "One Settings dialog; usage charts" },
];

/** The end of a page's name: "Server" isn't "Servers", nor 「服务端」 the start of 「服务端模块请求」. */
const END = /^(?![\w\u4e00-\u9fff])|^[里中的页内上下与和或并]/;
const isPage = (text) =>
  [...PAGES.en, ...PAGES.zh].some(
    (page) => text.startsWith(page) && END.test(text.slice(page.length)),
  );

/** "the X page of Settings", the other way round. */
const PAGE_OF =
  /([A-Z][\w&]*(?: (?:&|[\w-]+))*) (?:page|section|part|card|tab) (?:of|in) Settings\b/g;

/** The operating system's own settings, which a direction may name. */
const SYSTEM = /^(Privacy & Security|Notifications|隐私与安全性|通知)/;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const any = (names) => names.map(escape).join("|");

// `¦` stands where bold or a link ends (`marked`).
const DIRECTION =
  /(System |Agent |Project |系统|项目|组织)?(?:(?:Settings|(?<=System )settings)¦?(?:\s?[›→]\s?|\s[>/]\s)|设置¦?\s?[›→>]\s?)¦?(.+)/g;
const NAMED = [
  new RegExp(any([...RETIRED.en, ...RETIRED.zh]), "g"),
  new RegExp(`(?<!& )\\b(?:${any(RETIRED_WORDS.en)}) (?:settings )?(?:page|card|dialog)\\b`, "gi"),
  new RegExp(`(?:${any(RETIRED_WORDS.zh)})[」”]?\\s?(?:设置)?(?:页(?!数)|卡片|弹窗|对话框)`, "g"),
  /\bin Settings\b(?! ?[›→])/g,
  // Settings is a page of the app, no dialog.
  /(?<!(?:Project|Agent|Model) )\bSettings dialog\b/g,
  /(?:系统设置|「设置」)(?:对话框|弹窗)/g,
  // 「设置里的币种」, but not a model's, a group's or an organization's settings.
  /(?<!系统|模型|分组|组织|项目|Project |Agent |对话与)设置里的(?!选项\))/g,
  /(?:在|到|去)「?设置」?(?:里|中)/g,
];

/** The text without what Markdown adds to it, so that a name in bold or in a link reads as one. */
const plain = (line) => line.replace(/\*\*|\[|\]\([^)]*\)/g, "");
/** The same with `¦` where such a name may end. */
const marked = (line) => line.replace(/\*\*|\]\([^)]*\)/g, "¦").replaceAll("[", "");

/** What a line says wrong, each as the words found. */
export function faultsOf(line) {
  const text = plain(line);
  const found = [];
  for (const [all, whose = "", place] of marked(line).matchAll(DIRECTION)) {
    if (/^(Agent |Project |项目|组织)$/.test(whose)) continue;
    if (whose === "" ? isPage(place) : SYSTEM.test(place)) continue;
    found.push(all.replaceAll("¦", "").slice(0, 50));
  }
  for (const m of text.matchAll(PAGE_OF)) {
    // The words before the name belong to the sentence: "Open the Server page of Settings".
    const known = PAGES.en.some((page) => m[1] === page || m[1].endsWith(` ${page}`));
    if (!known) found.push(m[0]);
  }
  for (const named of NAMED) for (const m of text.matchAll(named)) found.push(m[0]);
  return found;
}

/** The code with its comments blanked, line for line. A glob's `/*` follows no space. */
export function withoutComments(code) {
  const blank = (text) => text.replace(/[^\n]/g, " ");
  return code
    .replace(/(^|[\s{(,])(\/\*[\s\S]*?\*\/)/g, (_, before, comment) => before + blank(comment))
    .replace(/(^|\s)\/\/.*$/gm, blank);
}

/** The files with texts people read. */
function files() {
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  return tracked.split("\0").filter((file) => {
    if (/(^|\/)(test|tests|e2e|vendor|dist)\/|CHANGELOG|\.gen\.|\.test\./.test(file)) return false;
    // Copies of the component kit's own pages, whose examples tell of made-up apps.
    if (file.startsWith("plugins/agent-development/skills/penguin-plugin/kit/")) return false;
    if (/^packages\/docs\/content\/.*\.md$|^README[^/]*\.md$/.test(file)) return true;
    if (/^plugins\/.*(\.md|\/package\.json)$/.test(file)) return true;
    if (/^\.agents\/skills\/penguin-[^/]*\/.*\.md$/.test(file)) return true;
    return (
      /\.(ts|tsx)$/.test(file) &&
      /^(library|plugins)\/[^/]+\/src\/|^packages\/(browser-extension|cli|core|desktop|server|web|web-plugin)\/src\//.test(
        file,
      )
    );
  });
}

/** Every fault in the repository, and every allowance nothing needs. */
export function check() {
  const used = new Set();
  const wrong = [];
  for (const file of files()) {
    const path = join(ROOT, file);
    if (!existsSync(path) || !lstatSync(path).isFile()) continue;
    const source = readFileSync(path, "utf8");
    const text = /\.tsx?$/.test(file) ? withoutComments(source) : source;
    text.split("\n").forEach((line, i) => {
      for (const words of faultsOf(line)) {
        const allowed = ALLOWED.find((a) => file.startsWith(a.file) && line.includes(a.text));
        if (allowed === undefined) wrong.push(`${file}:${i + 1}: ${words}`);
        else used.add(allowed);
      }
    });
  }
  const spare = ALLOWED.filter((a) => !used.has(a)).map((a) => `not needed: ${a.file}: ${a.text}`);
  return [...wrong, ...spare];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const faults = check();
  for (const fault of faults) console.error(fault);
  if (faults.length > 0) {
    console.error(
      `\n${faults.length} text(s) lead to a place Settings doesn't have. Name one of its pages, or where the option is now (packages/web/src/lib/settings-map.ts).`,
    );
    process.exit(1);
  }
  console.log("settings names: every direction leads to a page Settings has");
}
