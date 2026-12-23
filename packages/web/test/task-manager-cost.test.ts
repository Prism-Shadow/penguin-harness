// @vitest-environment jsdom
/**
 * The Task Manager page's total cost (the task-manager plugin's web half), with the app's own host
 * and theme: the cost reads in the currency the viewer chose, as every other cost in the app does.
 *
 * - With CNY chosen, a $1.50 machine total reads `¥10.50`; with USD, `$1.50`.
 * - A change of currency in Settings re-reads the open page's total without reopening it.
 * - By default, changing the system language changes the total's currency.
 * - A fixed currency survives language changes until the viewer clears that choice.
 * - A charge below a tenth of a cent reads `<$0.001` instead of reading as zero.
 */
// The face's host first: the page reads the tree through the app's `apiFetch`.
import "../src/web-app/plugin-host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import type { TaskTreeResponse } from "../../../plugins/task-manager/src/types";
import { TaskManagerPage } from "../../../plugins/task-manager/src/web/task-manager-page";
import { LocaleProvider, useLocale, type LangPref } from "../src/state/locale";
import { ThemeProvider, useTheme, type CurrencyPref } from "../src/state/theme";
import { CURRENCY_KEY } from "../src/state/theme-prefs";
import { mount, run, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

function tree(cost: number): TaskTreeResponse {
  return {
    at: "2026-12-04T08:00:00.000Z",
    machine: "box",
    users: [],
    tokens: { cacheRead: 0, cacheWrite: 0, output: 0, total: 1000, requests: 1, cost },
    idleTotal: 0,
  };
}

/** jsdom has no `matchMedia`; the theme asks whether the system is dark. */
const unmatchedQuery = (media: string) => ({
  matches: false,
  media,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

/** The Settings currency switch, as any component under the app's theme reaches it. */
let chooseCurrency: (currency: CurrencyPref) => void = () => undefined;
let chooseLanguage: (lang: LangPref) => void = () => undefined;
function CurrencySetting() {
  chooseCurrency = useTheme().setCurrency;
  chooseLanguage = useLocale().setLang;
  return null;
}

/** The page as the app mounts it, with `currency` chosen and the tree's total at `cost`. */
async function open(cost: number, currency?: "USD" | "CNY"): Promise<HTMLElement> {
  vi.stubGlobal("matchMedia", unmatchedQuery);
  if (currency) localStorage.setItem(CURRENCY_KEY, currency);
  stubFetch((request) =>
    request.path === "/api/me/tasks" ? json(tree(cost)) : apiError(404, "not_found"),
  );
  const { container } = await mount(
    h(LocaleProvider, null, h(ThemeProvider, null, h(CurrencySetting), h(TaskManagerPage))),
  );
  await waitFor(() => container.textContent?.includes("box") === true);
  return container;
}

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the Task Manager page's total cost", () => {
  it("follows the system language by default without saving a fixed currency", async () => {
    const language = vi.spyOn(navigator, "language", "get").mockReturnValue("zh-CN");
    const page = await open(1.5);
    expect(page.textContent).toContain("¥10.50");
    language.mockReturnValue("en-US");
    await run(() => window.dispatchEvent(new Event("languagechange")));
    expect(page.textContent).toContain("$1.50");
    expect(localStorage.getItem(CURRENCY_KEY)).toBeNull();
  });

  it("keeps a fixed currency across language changes until the viewer follows language", async () => {
    const page = await open(1.5, "USD");
    await run(() => chooseLanguage("zh"));
    expect(page.textContent).toContain("$1.50");
    await run(() => chooseCurrency("language"));
    expect(page.textContent).toContain("¥10.50");
    expect(localStorage.getItem(CURRENCY_KEY)).toBeNull();
    await run(() => chooseLanguage("en"));
    expect(page.textContent).toContain("$1.50");
  });

  it("reads in the currency the viewer chose", async () => {
    expect((await open(1.5, "CNY")).textContent).toContain("¥10.50");
    await unmountAll();
    const usd = (await open(1.5, "USD")).textContent;
    expect(usd).toContain("$1.50");
    expect(usd).not.toContain("¥");
  });

  it("follows a change of currency without reopening the page", async () => {
    const page = await open(1.5, "USD");
    expect(page.textContent).toContain("$1.50");
    await run(() => chooseCurrency("CNY"));
    expect(page.textContent).toContain("¥10.50");
    expect(page.textContent).not.toContain("$1.50");
  });

  it("keeps a charge below a tenth of a cent readable", async () => {
    expect((await open(0.0000123, "USD")).textContent).toContain("<$0.001");
  });
});
