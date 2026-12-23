/**
 * Group balances in the Web App: how an amount reads (balance.ts) — in the vendor's own figures
 * and in the display currency — what the header and the sidebar show for each state of a
 * reading (group-balance.tsx), how the per-account pin is read back out of the free-form prefs,
 * and the TokenDance banner: its per-browser dismissal, and the brand name set apart for the
 * sweep that rides it.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ModelBalanceResponse } from "@prismshadow/penguin-server/api";
import { providerInfo } from "@prismshadow/penguin-server/model-catalog";
import {
  displayBalance,
  formatAmount,
  formatBalance,
  isPinned,
  parsePinnedBalance,
} from "@prismshadow/penguin-library-model/web/models/balance";
import { balanceView } from "@prismshadow/penguin-library-model/web/models/group-balance";
import {
  TOKENDANCE_BANNER_DISMISSED_KEY,
  TokenDanceBanner,
  bannerDismissed,
  splitBrand,
} from "@prismshadow/penguin-library-model/web/models/tokendance-banner";
import { S } from "@prismshadow/penguin-web/internal";
import { elementsOf, readMarkup, seenText } from "@prismshadow/penguin-web/test-helpers/markup";

const reading: ModelBalanceResponse = {
  ok: true,
  provider: "deepseek",
  amount: "110.00",
  currency: "CNY",
  others: [{ amount: "5", currency: "USD" }],
  fetchedAt: "2026-09-30T06:05:00.000Z",
};

describe("formatting an amount", () => {
  it("writes two decimals with the common symbol, or the code where there is none", () => {
    expect(formatAmount({ amount: "110.00", currency: "CNY" })).toBe("¥110.00");
    expect(formatAmount({ amount: "0.162811", currency: "CNY" })).toBe("¥0.16");
    expect(formatAmount({ amount: "5", currency: "USD" })).toBe("$5.00");
    expect(formatAmount({ amount: "12.5", currency: "EUR" })).toBe("EUR 12.50");
  });

  it("lists every currency a reading holds, the headline first", () => {
    expect(reading.ok && formatBalance(reading)).toBe("¥110.00 · $5.00");
  });
});

describe("a balance in the display currency", () => {
  const single = (amount: string, currency: string) =>
    ({ ok: true, provider: "tokendance", amount, currency, fetchedAt: reading.fetchedAt }) as const;

  it("converts at the app's fixed rate, as money is shown elsewhere", () => {
    expect(displayBalance(single("128.46", "CNY"), "CNY")).toBe("¥128");
    expect(displayBalance(single("128.46", "CNY"), "USD")).toBe("$18.35");
    expect(displayBalance(single("12.5", "USD"), "CNY")).toBe("¥87.50");
    expect(displayBalance(single("0.162811", "CNY"), "CNY")).toBe("¥0.163");
  });

  it("sums every currency the account holds into one amount", () => {
    // ¥110 and $5: $15.71 + $5 in dollars, ¥110 + ¥35 in yuan.
    expect(reading.ok && displayBalance(reading, "USD")).toBe("$20.71");
    expect(reading.ok && displayBalance(reading, "CNY")).toBe("¥145");
  });

  it("keeps the vendor's own figures for a currency the rate does not cover", () => {
    expect(displayBalance(single("12.5", "EUR"), "CNY")).toBe("EUR 12.50");
    expect(displayBalance(single("n/a", "CNY"), "USD")).toBe("¥n/a");
  });
});

describe("what a balance reads as", () => {
  it("a reading: the amount in the display currency, the vendor's figures spoken behind it", () => {
    const view = balanceView({ loading: false, answer: reading }, "DeepSeek", "CNY");
    expect(view.text).toBe("¥145");
    expect(view.title).toContain("DeepSeek");
    expect(view.title).toContain("¥110.00 · $5.00");
    expect(view.title).not.toContain(S.models.balanceUnavailable);
    expect(balanceView({ loading: false, answer: reading }, "DeepSeek", "USD").text).toBe("$20.71");
  });

  it("an account the vendor says cannot make requests says so behind the amount", () => {
    const view = balanceView(
      { loading: false, answer: { ...reading, available: false } },
      "DeepSeek",
      "CNY",
    );
    expect(view.title).toContain(S.models.balanceUnavailable);
  });

  it("no balance is a muted dash: the update failed, with the reason and the vendor's status", () => {
    const view = balanceView(
      {
        loading: false,
        answer: {
          ok: false,
          provider: "tokendance",
          error: "upstream_failed",
          status: 401,
          message: "TokenDance answered the balance request with HTTP 401.",
          fetchedAt: reading.fetchedAt,
        },
      },
      "TokenDance",
      "CNY",
    );
    expect(view.text).toBe("—");
    expect(view.title.startsWith(S.models.balanceFailed(""))).toBe(true);
    expect(view.title).toContain(S.models.balanceErrors.upstream_failed!);
    expect(view.title).toContain("401");
  });

  it("a group on an address of its own is a dash with its own sentence: nothing failed, nothing is awaited", () => {
    const view = balanceView(
      {
        loading: false,
        answer: {
          ok: false,
          provider: "deepseek",
          error: "custom_base_url",
          message:
            "The DeepSeek group's requests do not go to DeepSeek, so no balance was asked for.",
          fetchedAt: reading.fetchedAt,
        },
      },
      "DeepSeek",
      "CNY",
    );
    expect(view.text).toBe("—");
    expect(view.updated).toBe(S.models.balanceOwnAddress("DeepSeek"));
    expect(view.title).toBe(view.updated);
    expect(view.title).not.toContain(S.models.balanceFailed(""));
  });

  it("a request that failed outright is a dash too; nothing read yet is not", () => {
    const failed = balanceView(
      { loading: false, requestError: "Network error" },
      "TokenDance",
      "CNY",
    );
    expect(failed.text).toBe("—");
    expect(failed.title).toContain("Network error");
    expect(balanceView(undefined, "TokenDance", "CNY").text).toBe("…");
    expect(balanceView({ loading: true }, "TokenDance", "USD").text).toBe("…");
  });
});

describe("the pinned balance", () => {
  it("reads a stored pin, and anything else as nothing pinned", () => {
    expect(parsePinnedBalance({ projectId: "p1", provider: "tokendance" })).toEqual({
      projectId: "p1",
      provider: "tokendance",
    });
    for (const raw of [
      undefined,
      null,
      "p1",
      [],
      {},
      { projectId: "p1" },
      { projectId: "", provider: "x" },
    ]) {
      expect(parsePinnedBalance(raw), JSON.stringify(raw)).toBeNull();
    }
  });

  it("names one Project's group: the same group in another Project is another balance", () => {
    const pin = { projectId: "p1", provider: "tokendance" };
    expect(isPinned(pin, "p1", "tokendance")).toBe(true);
    expect(isPinned(pin, "p2", "tokendance")).toBe(false);
    expect(isPinned(pin, "p1", "deepseek")).toBe(false);
    expect(isPinned(null, "p1", "tokendance")).toBe(false);
  });
});

describe("the TokenDance banner's dismissal", () => {
  it("is remembered per browser under its own key", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    expect(bannerDismissed(storage)).toBe(false);
    storage.setItem(TOKENDANCE_BANNER_DISMISSED_KEY, "1");
    expect(bannerDismissed(storage)).toBe(true);
  });

  it("a storage that refuses to answer shows the banner rather than failing", () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error("denied");
      },
      setItem: () => undefined,
    };
    expect(bannerDismissed(broken)).toBe(false);
  });
});

describe("the TokenDance banner's sweep", () => {
  it("sets the brand name in an element of its own, and the sentence still reads whole", () => {
    expect(splitBrand("Connect TokenDance to start", "TokenDance")).toEqual([
      "Connect ",
      " to start",
    ]);
    const brand = providerInfo("tokendance")!.label;
    const html = renderToStaticMarkup(createElement(TokenDanceBanner, { onConnect: () => {} }));
    const sentence = elementsOf(readMarkup(html)).find((el) => el.tag === "p")!;
    expect(seenText(sentence)).toBe(S.models.tokenDanceBanner);
    expect(sentence.children.filter((child) => typeof child !== "string").map(seenText)).toEqual([
      brand,
    ]);
  });

  it("leaves a wording without the name plain", () => {
    expect(splitBrand("Connect your wallet", "TokenDance")).toBeNull();
    expect(splitBrand("TokenDance", "")).toBeNull();
  });
});
