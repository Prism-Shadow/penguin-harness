/**
 * Settings search (library/setting/src/web/settings-search.ts): one bilingual row per setting.
 *
 * - A Chinese query finds its row in the English interface, named in English; so do pinyin
 *   initials, other words for it, an old page's name and a mistyped word.
 * - What says what to do finds what it is about; what is not here finds nothing.
 * - A result opens its page at the row, a sub-page, a plugin's page or a screen outside Settings.
 * - A member finds nothing of the server's, nor a password that can't be changed.
 * - While the sandbox is off, what its switch hides leads to the switch.
 * - Every row is found by each of its names, and no two results read the same.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  SEARCH_ROWS,
  pinyinInitials,
  searchSettings,
  type SearchContext,
  type SearchRow,
} from "@prismshadow/penguin-library-setting/web/settings-search";
import { newPlace } from "../src/lib/settings-map";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { COMPUTER, SANDBOX_OFF, rowsFor, viewer } from "./helpers/settings-search-rows";

const labelOf = (row: SearchRow) =>
  typeof row.label === "function" ? row.label(zh) : row.label.zh;
const find = (query: string, context = admin) => searchSettings(query, context, rowsFor(context));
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

  it("finds a row by the pinyin initials of its Chinese name", () => {
    expect(pinyinInitials("公司模式")).toBe("gsms");
    expect(searchSettings("gsms", admin).map((r) => r.row.id)).toContain("company-mode");
  });

  it.each([
    // What to do comes first, or last, or both.
    ["怎么修改密码", "password"],
    ["change my password", "password"],
    ["删除账号", "profile"],
    // Written apart, together or in the plural; several words of one row; a whole word of them.
    ["log out", "logout"],
    ["logout", "logout"],
    ["proxies", "proxy-address"],
    ["外观 主题", "theme"],
    ["通知声音", "category-notifications"],
    // Other words for it, and the name a page had.
    ["暗黑模式", "color-mode"],
    ["billing", "category-usage"],
    ["网络与限制", "category-network"],
    // Mistyped.
    ["pasword", "password"],
    ["快捷健", "category-keyboard"],
  ])("finds for %s first %s", (query, id) => {
    expect(find(query)[0]?.row.id).toBe(id);
  });

  it.each([
    ["网络与限制", "/settings/server"],
    ["币种", "/usage#currency"],
    ["模型配置", "/models"],
    ["清理临时文件", "/settings/storage/storage/temporary-files"],
    ["Chrome 扩展", "/settings/access#chrome-extension"],
    ["采集", `/settings/plugins/${COMPUTER}#field:computer-use.capture`],
  ])("opens %s where it is", (query, to) => {
    expect(find(query).map((r) => decodeURIComponent(r.to))).toContain(to);
  });

  it.each(["机器人", "mbps", "怎么办", "   "])(
    "finds nothing for %s, which is not here",
    (query) => {
      expect(find(query).map((r) => r.row.id)).toEqual([]);
    },
  );

  it("keeps the server's rows and an unusable password from a member", () => {
    expect(searchSettings("代理", member)).toEqual([]);
    expect(searchSettings("代理", admin).length).toBeGreaterThan(0);
    const desktop = viewer(false, "desktop");
    expect(searchSettings("密码", desktop).map((r) => r.row.id)).not.toContain("password");
    expect(searchSettings("密码", member).map((r) => r.row.id)).toContain("password");
  });

  it("keeps the options of plugins and the server's pages from a member", () => {
    expect(find("采集", member)).toEqual([]);
    expect(find("Chrome 扩展", member).map((r) => r.row.id)).not.toContain(
      "chromeExtension:chrome-extension",
    );
    expect(find("备份", member)).toEqual([]);
    expect(find("备份").length).toBeGreaterThan(0);
  });

  it("lists the sandbox once, and finds its switch by what it hides while it is off", () => {
    const search = (query: string) =>
      searchSettings(query, admin, rowsFor(admin, [SANDBOX_OFF])).map((r) => r.to);
    const switchRow = "/settings/access#field:sandbox.enabled";
    for (const query of ["沙箱", "Agent 沙箱", "sandbox"]) {
      const found = searchSettings(query, admin, rowsFor(admin, [SANDBOX_OFF]));
      const read = found.map((r) => `${r.label} — ${r.where}`);
      expect(new Set(read).size, query).toBe(read.length);
      expect(search(query)).toContain(switchRow);
    }
    expect(search("屏蔽路径")[0]).toBe(switchRow);
    expect(search("masked paths")[0]).toBe(switchRow);
  });

  it("finds every row by its names and by each of its other words", () => {
    const here = { ...viewer(true, "desktop"), sidebarMaterial: true };
    const missed: string[] = [];
    for (const row of SEARCH_ROWS) {
      if (row.when !== undefined && !row.when(here)) continue;
      const names = typeof row.label === "function" ? [row.label(zh), row.label(en)] : [];
      // An old page's name gives way to the page that has its settings now.
      const place = row.id.startsWith("category-") ? newPlace({ category: row.category }) : null;
      const now = place === null || "outside" in place ? row.id : `category-${place.category}`;
      for (const word of [...names, ...(row.also ?? [])]) {
        if (!searchSettings(word, here).some(({ row: { id } }) => id === row.id || id === now)) {
          missed.push(`${row.id}: ${word}`);
        }
      }
    }
    expect(missed).toEqual([]);
  });

  it.each([zh, en])("has no two results that read the same (%#)", (dictionary) => {
    setActiveStrings(dictionary);
    const everything: SearchContext = { ...admin, viewer: { ...admin.viewer } };
    const read = rowsFor(everything)
      .flatMap((row) => searchSettings(labelOf(row), everything, [row]))
      .map((r) => `${r.label} — ${r.where}`);
    expect(read.filter((text, i) => read.indexOf(text) !== i)).toEqual([]);
  });
});
