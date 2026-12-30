// @vitest-environment jsdom
/**
 * The context panel's word on the compaction threshold.
 *
 * - An Agent without a threshold of its own: the ring fills against the automatic one, and the
 *   panel says it is automatic.
 * - An Agent with one: the panel offers the way back, which removes the stored number. One click
 *   is one save.
 * - An Agent whose config isn't known: the panel offers nothing that would change it.
 */
import { act, createElement as h, useState } from "react";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { ContextGauge } from "@prismshadow/penguin-library-session/web/chat/context-gauge";
import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { button, click, mount, unmountAll, waitFor } from "./helpers/dom";
import { json, stubFetch } from "./helpers/fetch";

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

/** The server's report, its threshold read at each request. */
const report = (threshold: () => number) =>
  stubFetch(() =>
    json({
      systemPrompt: 64_000,
      toolDefs: 0,
      userMessages: 0,
      assistantMessages: 0,
      toolRequests: 0,
      toolResults: 0,
      total: 64_000,
      topTools: [],
      topFiles: [],
      contextClosed: false,
      compactionThreshold: threshold(),
    } satisfies SessionContextResponse),
  );
const shows = (text: string) => document.body.textContent?.includes(text) === true;
const ringButton = () => document.querySelector<HTMLButtonElement>("button[aria-controls]")!;

it("says that the threshold is automatic, and takes the Agent back to it from its own", async () => {
  let stored: number | null = 400_000;
  let saved!: () => void;
  report(() => stored ?? 256_000);
  function Composer() {
    const [limit, setLimit] = useState(stored);
    return h(ContextGauge, {
      now: 64_000,
      window: 1_000_000,
      compactionLimit: limit,
      sessionId: "s1",
      agentName: "Helper",
      onChangeCompactionLimit: async (next) => {
        await new Promise<void>((resolve) => (saved = resolve));
        setLimit((stored = next));
      },
    });
  }
  await mount(h(Composer));
  const ring = ringButton();
  expect(ring.getAttribute("aria-label")).toContain("16% · 64k/400k");

  await click(ring);
  await waitFor(() => shows("64k / 400k"));
  expect(shows(en.chat.contextThresholdAutomatic)).toBe(false);
  await click(button(en.chat.contextThresholdUseAutomatic));
  expect(button(en.chat.contextThresholdUseAutomatic).disabled).toBe(true);
  await act(async () => saved());

  await waitFor(() => shows(en.chat.contextThresholdAutomatic));
  expect(stored).toBeNull();
  expect(shows("64k / 256k")).toBe(true);
  expect(ring.getAttribute("aria-label")).toContain("25% · 64k/256k");
});

it("offers no way back while the Agent's config isn't known", async () => {
  report(() => 256_000);
  await mount(
    h(ContextGauge, {
      now: 64_000,
      window: 1_000_000,
      sessionId: "s1",
      onChangeCompactionLimit: async () => undefined,
    }),
  );
  await click(ringButton());
  await waitFor(() => shows("64k / 256k"));
  expect(shows(en.chat.contextThresholdUseAutomatic)).toBe(false);
  expect(shows(en.chat.contextThresholdAutomatic)).toBe(false);
});
