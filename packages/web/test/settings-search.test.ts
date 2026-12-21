/**
 * Settings search (library/setting/src/web/settings-search.ts): one bilingual row per setting.
 *
 * - Given a Chinese query in the English interface, or an English one in the Chinese interface,
 *   the row is found and named in the interface's language.
 * - Given the pinyin initials of a Chinese name ("zt"), the row is found.
 * - Given a word only a synonym holds ("dark mode", "镜像"), the row is found.
 * - Given a member, no row of a server category is found, nor the password where none can be
 *   changed; an admin finds them.
 * - Given a query for a screen outside Settings (Models), the result opens that screen; Project
 *   settings open over the page Settings was opened from.
 * - Given a result inside Settings, it opens the category at the row's anchor; a category's own
 *   result opens the category; a sub-page's, the sub-page.
 * - Given an empty query, nothing is found.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  pinyinInitials,
  searchSettings,
  type SearchContext,
} from "@prismshadow/penguin-library-setting/web/settings-search";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { visibleSettingsCategories, type SettingsViewer } from "../src/lib/settings-categories";

const viewer = (isAdmin: boolean, sessionVia: SettingsViewer["sessionVia"] = "password") => {
  const v: SettingsViewer = { isAdmin, sessionVia };
  const context: SearchContext = { viewer: v, categories: visibleSettingsCategories(v) };
  return context;
};
const admin = viewer(true);
const member = viewer(false);

afterEach(() => setActiveStrings(zh));

describe("settings search", () => {
  it("finds a row by its Chinese name in the English interface, named in English", () => {
    setActiveStrings(en);
    const [first] = searchSettings("主题", admin);
    expect(first?.label).toBe(en.settings.theme);
    expect(first?.to).toBe("/settings/appearance#theme");
  });

  it("finds a row by its English name in the Chinese interface, named in Chinese", () => {
    const [first] = searchSettings("proxy address", admin);
    expect(first?.label).toBe(zh.settings.proxyAddress);
    expect(first?.where).toBe(zh.settingsPage.categories.network.title);
  });

  it("finds a row by the pinyin initials of its Chinese name", () => {
    expect(pinyinInitials("公司模式")).toBe("gsms");
    expect(searchSettings("gsms", admin).map((r) => r.row.id)).toContain("company-mode");
  });

  it("finds a row by a synonym", () => {
    expect(searchSettings("dark mode", admin)[0]?.row.id).toBe("color-mode");
    expect(searchSettings("镜像", admin)[0]?.row.id).toBe("plugin-sources");
  });

  it("keeps the server's rows and an unusable password from a member", () => {
    expect(searchSettings("代理", member)).toEqual([]);
    expect(searchSettings("代理", admin).length).toBeGreaterThan(0);
    const desktop = viewer(false, "desktop");
    expect(searchSettings("密码", desktop).map((r) => r.row.id)).not.toContain("password");
    expect(searchSettings("密码", member).map((r) => r.row.id)).toContain("password");
  });

  it("opens a screen outside Settings for its rows", () => {
    const models = searchSettings("模型库", admin).find((r) => r.row.id === "models");
    expect(models?.to).toBe("/models");
    expect(models?.where).toBe(zh.settingsPage.opensElsewhere);
    const project = searchSettings("Project 设置", admin, undefined, "/chat/abc?x=1").find(
      (r) => r.row.id === "project-settings",
    );
    expect(project?.to).toBe("/chat/abc?projectSettings=general");
    expect(searchSettings("机器", member).map((r) => r.row.id)).not.toContain("machines");
  });

  it("opens a category, a row by its anchor, or a sub-page", () => {
    expect(searchSettings("外观", admin)[0]?.to).toBe("/settings/appearance");
    expect(searchSettings("币种", admin)[0]?.to).toBe("/settings/usage#currency");
    expect(searchSettings("npm", admin)[0]?.to).toBe("/settings/plugins/sources");
  });

  it("finds nothing for an empty query", () => {
    expect(searchSettings("   ", admin)).toEqual([]);
  });
});
