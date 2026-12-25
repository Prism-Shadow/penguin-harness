// @vitest-environment jsdom
/**
 * The ranking at the foot of the context panel (chat/context-gauge.tsx).
 *
 * - Given two tools and four files, the longer list keeps its room while the shorter one shows, out
 *   of sight and out of the keyboard's and a screen reader's reach.
 * - Given a panel that opens before its figures, it keeps as many rows free as the last answer had.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ContextGauge } from "@prismshadow/penguin-library-session/web/chat/context-gauge";
import { click, mount, unmountAll, waitForMotion } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const TOOLS = ["read_file", "exec_command"];
const FILES = ["a.ts", "b.ts", "c.ts", "d.ts"];
const answer = () =>
  json({
    total: 39_000,
    systemPrompt: 7_700,
    toolDefs: 2_800,
    userMessages: 24,
    assistantMessages: 2_900,
    toolRequests: 1_400,
    toolResults: 24_176,
    topTools: TOOLS.map((name) => ({ name, tokens: 5_000 })),
    topFiles: FILES.map((name) => ({ path: `/work/${name}`, tokens: 2_000 })),
    contextClosed: false,
    compactionThreshold: 256_000,
  });

beforeEach(() => {
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const reached = (ready: () => boolean) => waitForMotion(ready, 10_000);
const heading = () => document.querySelector(`[aria-label="${S.chat.contextRankLabel}"]`);
/** The lists under the ranking's heading: what each row says first, and whether it is out of reach. */
const lists = () =>
  [...heading()!.parentElement!.nextElementSibling!.querySelectorAll("ul")].map((list) => ({
    rows: [...list.children].map((row) => row.firstElementChild?.textContent ?? row.textContent),
    away: list.closest("[inert].invisible") !== null,
  }));

async function open() {
  await mount(
    h(
      LocaleProvider,
      null,
      h(ContextGauge, {
        now: 39_000,
        window: 1_000_000,
        compactionLimit: 256_000,
        sessionId: "s1",
      }),
    ),
  );
  await click(document.querySelector("[data-slot=context-ring]")!.closest("button")!);
  await reached(() => heading() !== null);
}

it("keeps the longer list's room from tools to files, and for the next panel", async () => {
  stubFetch(answer);
  await open();
  await reached(() => lists().length === 2);
  expect(lists()).toEqual([
    { rows: TOOLS, away: false },
    { rows: FILES, away: true },
  ]);
  const files = [...heading()!.querySelectorAll<HTMLElement>("*")].find(
    (el) => el.childElementCount === 0 && el.textContent === S.chat.contextRankFiles,
  )!;
  await click(files);
  expect(lists().map((list) => list.away)).toEqual([true, false]);

  await unmountAll();
  stubFetch(() => new Promise<Response>(() => {}));
  await open();
  expect(lists()).toHaveLength(1);
  expect(lists()[0]!.rows).toHaveLength(FILES.length);
  expect(lists()[0]!.rows[0]).toBe(S.common.loading);
});
