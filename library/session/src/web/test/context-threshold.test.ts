// @vitest-environment jsdom
/**
 * The compaction threshold in the context panel (chat/context-gauge.tsx), by the keyboard.
 *
 * - Given the threshold's row, when the arrow keys open its menu and pick another size, the
 *   confirmation opens on that size, and nothing is written before Save.
 * - Given "Other…", the confirmation opens on the size in force, to be edited.
 * - Given the size already in force, a pick asks nothing.
 * - Given an answer that fails, the bar above the row stays, so the row does not move.
 * - Given an Agent that never compacts, or a box with no Agent to write to, the row is text.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider, S, humanizeTokens } from "@prismshadow/penguin-web/internal";
import { ContextGauge } from "@prismshadow/penguin-library-session/web/chat/context-gauge";
import {
  button,
  click,
  dialogs,
  field,
  mount,
  unmountAll,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const IN_FORCE = 256_000;
/** What the server read from the Agent's config: null while compaction is off. */
let serverReads: number | null;

beforeEach(() => {
  serverReads = IN_FORCE;
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch(() =>
    json({
      total: 39_000,
      systemPrompt: 7_700,
      toolDefs: 2_800,
      userMessages: 24,
      assistantMessages: 2_900,
      toolRequests: 1_400,
      toolResults: 24_200,
      topTools: [],
      topFiles: [],
      contextClosed: false,
      compactionThreshold: serverReads,
    }),
  );
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** By the clock and not by rounds: the first open of a cold page is slow on a busy machine. */
const reached = (ready: () => boolean) => waitForMotion(ready, 10_000);

/** The gauge with its panel open and the figures in it. */
async function openPanel(
  over: Partial<ComponentProps<typeof ContextGauge>> = {},
  // Read while waiting: `S` changes language when the provider mounts.
  shows = () => S.chat.contextFree,
) {
  const change = vi.fn(async (_tokens: number) => {});
  const props: ComponentProps<typeof ContextGauge> = {
    now: 39_000,
    window: 1_000_000,
    compactionLimit: IN_FORCE,
    sessionId: "s1",
    agentName: "Ferry",
    onChangeCompactionLimit: change,
    ...over,
  };
  await mount(h(LocaleProvider, null, h(ContextGauge, props)));
  await click(document.querySelector("[data-slot=context-ring]")!.closest("button")!);
  await reached(() => document.body.textContent!.includes(shows()));
  return change;
}

const press = (key: string) =>
  act(async () => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
const rows = () => [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
const limit = () => button(`${S.chat.contextThreshold} ${humanizeTokens(IN_FORCE)}`);

/** The menu, opened by the arrow key on its button. */
async function openMenu() {
  await act(async () => limit().focus());
  await press("ArrowDown");
  await reached(() => rows().includes(document.activeElement as HTMLElement));
}

describe("the threshold's row", () => {
  it("proposes the size the arrow keys pick, and writes it on Save alone", async () => {
    const change = await openPanel();
    await openMenu();
    const other = rows().findIndex((r) => r.getAttribute("aria-checked") === "false");
    for (let i = 0; i < 12 && document.activeElement !== rows()[other]; i++)
      await press("ArrowDown");
    const picked = rows()[other]!.textContent!;
    await press("Enter");
    await reached(() =>
      dialogs().some((d) => d.textContent!.includes(S.chat.contextThresholdTitle)),
    );
    const proposed = Number(field(S.chat.contextThresholdField).value);
    expect(picked).toContain(humanizeTokens(proposed));
    expect(proposed).not.toBe(IN_FORCE);
    expect(change).not.toHaveBeenCalled();
    await click(button(S.common.save));
    expect(change.mock.calls).toEqual([[proposed]]);
  });

  it("opens the confirmation on the size in force for another number", async () => {
    await openPanel();
    await openMenu();
    await press("End");
    expect(document.activeElement!.textContent).toBe(S.chat.contextThresholdOther);
    await press("Enter");
    await reached(() =>
      dialogs().some((d) => d.textContent!.includes(S.chat.contextThresholdTitle)),
    );
    expect(field(S.chat.contextThresholdField).value).toBe(String(IN_FORCE));
  });

  it("asks nothing when the size in force is picked again", async () => {
    await openPanel();
    await openMenu();
    const same = rows().find((r) => r.getAttribute("aria-checked") === "true")!;
    await click(same);
    await reached(() => rows().length === 0);
    expect(dialogs().some((d) => d.textContent!.includes(S.chat.contextThresholdTitle))).toBe(
      false,
    );
  });

  it("stays under the bar when the figures cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch(() => apiError(500, "internal"));
    await openPanel({}, () => S.chat.contextBreakdownFailed);
    const bar = limit().closest("dl")!.previousElementSibling!;
    expect(bar.getAttribute("aria-hidden")).toBe("true");
    expect(bar.children).toHaveLength(2);
  });

  it("is text where there is nothing to change", async () => {
    await openPanel({ onChangeCompactionLimit: undefined });
    expect(document.querySelector("dd button")).toBeNull();
    await unmountAll();
    serverReads = null;
    await openPanel({ compactionLimit: 0 });
    expect(document.querySelector("dd button")).toBeNull();
    expect(document.body.textContent).toContain(S.chat.contextThresholdOff);
  });
});
