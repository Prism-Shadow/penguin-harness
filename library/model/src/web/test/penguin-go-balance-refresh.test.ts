// @vitest-environment jsdom
/**
 * Penguin Go uses the shared balance controls, against the real browser API wrappers.
 *
 * - Given a group header, mounting reads once; time alone never refreshes it, while the
 *   menu's refresh forces a new read. Pinning reads once and refreshes every five minutes,
 *   updating both copies; unpinning stops polling, and the account preference is written.
 * - Given an amount on screen, a group moved to an address of its own is read again past the
 *   cache, and the amount leaves the header; a render that changes nothing
 *   about the connection reads nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { providerInfo } from "@prismshadow/penguin-server/model-catalog";
import {
  GroupBalance,
  PinnedBalanceBadge,
} from "@prismshadow/penguin-library-model/web/models/group-balance";
import {
  ProjectProvider,
  ThemeProvider,
  en,
  setActiveStrings,
  zh,
  noteLocalShown,
} from "@prismshadow/penguin-web/internal";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  click,
  entryWords,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

describe("Penguin Go balance refresh", () => {
  beforeEach(() => {
    // The window's own content is on screen: the balance is a remote read that waits for it.
    noteLocalShown();
    setActiveStrings(en);
    localStorage.clear();
    localStorage.setItem("penguin.currency", "CNY");
    vi.stubGlobal("matchMedia", (media: string) => ({
      media,
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(async () => {
    await unmountAll();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setActiveStrings(zh);
  });

  it("reads on mount and manual refresh, and polls only while pinned every five minutes", async () => {
    let reads = 0;
    const server = stubFetch((request) => {
      if (request.path === "/api/me/prefs") return json({ prefs: {} });
      if (request.path === "/api/projects")
        return json({ projects: [{ projectId: "go-refresh", role: "owner" }] });
      if (request.path.endsWith("/agents")) return json({ agents: [] });
      if (request.path.endsWith("/models/balance")) {
        reads++;
        return json({
          ok: true,
          provider: "penguin-go",
          amount: String(reads * 7),
          currency: "CNY",
          fetchedAt: "2026-10-13T00:00:00Z",
        });
      }
      return apiError(404, "not_found");
    });
    const balances = () => server.requests.filter((r) => r.path.endsWith("/models/balance"));
    await mount(
      h(
        ThemeProvider,
        null,
        h(
          ProjectProvider,
          null,
          h(GroupBalance, {
            projectId: "go-refresh",
            provider: providerInfo("penguin-go")!,
            connection: undefined,
          }),
          h(PinnedBalanceBadge),
        ),
      ),
    );
    await waitFor(() => document.body.textContent?.includes("¥7") === true);
    expect(balances()).toHaveLength(1);
    expect(balances()[0]!.query.get("provider")).toBe("penguin-go");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300_000);
    });
    expect(balances()).toHaveLength(1);

    /** Opens the balance menu, unless it is open already (a row's close can still be settling). */
    const openMenu = async () => {
      const trigger = document.querySelector('button[aria-haspopup="menu"]')!;
      if (trigger.getAttribute("aria-expanded") !== "true") await click(trigger);
    };
    /** The open balance menu's row that reads `label`. */
    const row = (label: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => entryWords(item) === label,
      )!;
    await openMenu();
    await click(row(en.models.balanceRefresh));
    await waitFor(() => reads === 2);
    expect(balances()[1]!.query.get("force")).toBe("1");
    await openMenu();
    await click(row(en.models.pinBalance));
    await waitFor(() => reads === 3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299_999);
    });
    expect(reads).toBe(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await waitFor(() => reads === 4);
    /** The words in view: what only a screen reader gets is left out. */
    const amounts = [
      ...document.querySelectorAll("button[aria-haspopup='menu'], [data-slot=icon-text]"),
    ].map((element) => {
      const seen = element.cloneNode(true) as Element;
      for (const spoken of seen.querySelectorAll(".sr-only")) spoken.remove();
      return seen.textContent?.trim();
    });
    expect(amounts).toEqual(["¥28.00", "¥28.00"]);

    await openMenu();
    await click(row(en.models.unpinBalance));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600_000);
    });
    expect(reads).toBe(4);
    const pins = server.requests.filter((r) => r.path === "/api/me/prefs" && r.method === "PUT");
    expect(pins.map((r) => r.body)).toEqual([
      { pinnedBalance: { projectId: "go-refresh", provider: "penguin-go" } },
      { pinnedBalance: null },
    ]);
  });

  it("drops the amount when the group moves to an address of its own, without a reload", async () => {
    let moved = false;
    const server = stubFetch((request) => {
      if (request.path.endsWith("/models/balance")) {
        const answer = { provider: "deepseek", fetchedAt: "2026-12-23T00:00:00Z" };
        return moved
          ? json({ ...answer, ok: false, error: "custom_base_url", message: "elsewhere" })
          : json({ ...answer, ok: true, amount: "110", currency: "CNY" });
      }
      return apiError(404, "not_found");
    });
    const forced = () =>
      server.requests
        .filter((r) => r.path.endsWith("/models/balance"))
        .map((r) => r.query.get("force"));
    const header = (connection: { baseUrl?: string; apiKeyMasked: string }) =>
      h(
        ThemeProvider,
        null,
        h(GroupBalance, {
          projectId: "ds-moves",
          provider: providerInfo("deepseek")!,
          connection,
        }),
      );
    const page = await mount(header({ apiKeyMasked: "sk-…0001" }));
    await waitFor(() => page.container.textContent?.includes("¥110") === true);
    await page.rerender(header({ apiKeyMasked: "sk-…0001" }));
    expect(forced()).toHaveLength(1);

    moved = true;
    await page.rerender(
      header({ apiKeyMasked: "sk-…0001", baseUrl: "https://llm.corp.example/v1" }),
    );
    // Without a number to show, the header has no balance at all.
    await waitFor(() => page.container.textContent?.includes("¥110") === false);
    expect(page.container.querySelector("button")).toBeNull();
    expect(forced()).toHaveLength(2);
    expect(forced()[1]).toBe("1");
  });
});
