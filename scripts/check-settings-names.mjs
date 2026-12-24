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
 * - "in Settings" with no page: a reader has eight to look through, and the option may have left.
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
    "Proxy options",
  ],
  zh: [
    "用量与费用",
    "对话与存储",
    "用户与组织",
    "网络与限制",
    "备份与迁移",
    "代理选项",
    "应用信息",
  ],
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
  // For who writes the code: what a reader's choice there does to it.
  { file: "library/ui-rules/src/rules/type.ts", text: "in Settings" },
  // What a released version was called then.
  { file: "packages/web/src/lib/release-notes-data.ts", text: "「存储空间」页显示数据占用情况" },
  {
    file: "packages/web/src/lib/release-notes-data.ts",
    text: "the Storage page shows what the data",
  },
];

/** The operating system's own settings, which a direction may name. */
const SYSTEM = /^(Privacy & Security|Notifications|隐私与安全性|通知)/;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const any = (names) => names.map(escape).join("|");

const DIRECTION = /(System |Agent |Project |系统|项目|组织)?(Settings|设置)\s?[›→]\s?(.+)/gi;
const NAMED = [
  new RegExp(any([...RETIRED.en, ...RETIRED.zh]), "g"),
  new RegExp(`\\b(?:${any(RETIRED_WORDS.en)}) (?:settings )?(?:page|card|dialog)\\b`, "gi"),
  new RegExp(`(?:${any(RETIRED_WORDS.zh)})[」”]?\\s?(?:设置)?(?:页(?!数)|卡片|弹窗|对话框)`, "g"),
  /\bin Settings\b(?! ?[›→])/g,
  /(?:在|到|去)「?设置」?(?:里|中)/g,
];

/** The text without what Markdown adds to it, so that a name in bold or in a link reads as one. */
const plain = (line) => line.replace(/\*\*|\[|\]\([^)]*\)/g, "");

/** What a line says wrong, each as the words found. */
export function faultsOf(line) {
  const text = plain(line);
  const found = [];
  for (const m of text.matchAll(DIRECTION)) {
    const [, whose, word, place] = m;
    if (word !== "设置" && word !== "Settings" && whose === undefined) continue;
    if (/^(Agent |Project |项目|组织)$/i.test(whose ?? "")) continue;
    const known = [...PAGES.en, ...PAGES.zh].some((page) => place.startsWith(page));
    const system = whose !== undefined && SYSTEM.test(place);
    if (system || (known && whose === undefined)) continue;
    found.push(m[0].slice(0, 50));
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
