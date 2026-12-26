/**
 * What the app, its plugins, the `penguin` command and the documentation tell people about where a
 * setting is (scripts/check-settings-names.mjs, which says what it reads and refuses).
 *
 * - Given the repository's texts, each direction leads to a page Settings has, and no text uses the
 *   name of a page or a card from before.
 * - Given the app's dictionaries, the script knows each page by the name on screen, and each old
 *   page by the name it had.
 * - Given one line, a wrong name is found in bold, in a link and in either language; the system's,
 *   an Agent's and a Project's settings are not taken for these.
 */
import { describe, expect, it } from "vitest";
import {
  PAGES,
  RETIRED,
  RETIRED_WORDS,
  check,
  faultsOf,
  withoutComments,
} from "../../../scripts/check-settings-names.mjs";
import { SETTINGS_PAGES } from "../src/lib/settings-map";
import { zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";

/** The old pages whose name is a word the texts need for other things, or a page's name still. */
const COMMON = ["Appearance", "外观", "Keyboard", "快捷键", "Plugins", "插件"];

it("leads people to pages Settings has, everywhere", () => {
  expect(check()).toEqual([]);
}, 60_000);

it("knows the pages, and those before, by the app's own names", () => {
  for (const [names, d] of [
    [PAGES.zh, zh],
    [PAGES.en, en],
  ] as const) {
    expect(names).toEqual(SETTINGS_PAGES.map((page) => d.settingsPage.pages[page]));
  }
  for (const [lang, d] of [
    ["zh", zh],
    ["en", en],
  ] as const) {
    const known = [...RETIRED[lang], ...RETIRED_WORDS[lang], ...COMMON].map((n) => n.toLowerCase());
    const before = Object.values(d.settingsPage.categories).map((c) => c.title.toLowerCase());
    expect(before.filter((title) => !known.includes(title))).toEqual([]);
  }
});

describe("a line", () => {
  it.each([
    ["Turn it on in **Settings** › **General**.", "Settings › General."],
    ["见[设置 › 已归档对话](/settings#已归档对话)。", "设置 › 已归档对话。"],
    ["open Settings → Plugins → Computer Use", "Settings → Plugins → Computer Use"],
    ["Open the About dialog.", "About dialog"],
    ["由管理员在**用户管理**页重置", "用户管理页"],
    ["选择「沙箱」卡片上的保存", "沙箱」卡片"],
    ["a switch in **Settings**.", "in Settings"],
    ["到设置中重新开启", "到设置中"],
    ["Open Settings > General", "Settings > General"],
    ["under Settings / Plugins", "Settings / Plugins"],
    ["the Archived chats page of Settings", "Archived chats page of Settings"],
    ["in the Users section of Settings", "Users section of Settings"],
    ["close the Settings dialog", "Settings dialog"],
    ["在「设置 › 服务端模块请求」中", "设置 › 服务端模块请求」中"],
    ["币种跟随设置里的币种", "设置里的"],
    ["(System settings › Server › Company mode)", "System settings › Server › Company mode)"],
  ])("with a wrong place: %s", (line, words) => {
    expect(faultsOf(line)).toContain(words);
  });

  it.each([
    "Open **Settings › Account & users**.",
    "在[设置 › 存储与备份 › 已归档对话](/settings#已归档对话)中",
    "allow it in System Settings › Privacy & Security › Accessibility",
    "在「系统设置 › 隐私与安全性 › 辅助功能」中允许",
    "Agent 设置 › 定时任务",
    "使用项目设置 › 多模态模型中绑定的模型",
    "在分组设置里粘贴 key",
    "在**设置 › 对话与通知**把**打开链接的方式**改掉",
    "the Account & users page",
    "Open the Server page of Settings",
    "请检查模型设置里的地址",
    "the **Plugins** page",
    "本机页数",
  ])("with nothing wrong: %s", (line) => {
    expect(faultsOf(line)).toEqual([]);
  });
});

it("reads code without its comments, line for line", () => {
  const code =
    'const a = "x/**/*.ts"; // Settings › About\n/** Settings › About\n */\nconst b = 1;';
  expect(
    withoutComments(code)
      .split("\n")
      .map((l) => l.trimEnd()),
  ).toEqual(['const a = "x/**/*.ts";', "", "", "const b = 1;"]);
});
