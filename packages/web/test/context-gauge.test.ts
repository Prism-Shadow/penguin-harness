// @vitest-environment jsdom
/**
 * ContextGauge, ContextPanel, and ThresholdDialog (library/session/src/web/chat/context-gauge.tsx):
 *
 * - Given an Agent with an unset compaction threshold (`compactionLimit: null`) on a tiered 1M
 *   model, when the composer ring renders and its panel opens, the ring fills against the
 *   automatic tier threshold (`175k`) and the panel shows `Auto 175k` alongside `Max context 1M`.
 * - Given an Agent with a manual threshold (`256k`), when the user opens the threshold dialog from
 *   the panel and clicks "Use automatic" (or clears the field and saves), `onChangeCompactionLimit`
 *   is called with `null` and the panel reloads into automatic mode.
 * - Given a server context report with `compactionThreshold: null` (`disabled` or `null`), even if
 *   the client holds a stale local `compactionLimit`, when the panel settles, it uses the model
 *   window as basis, omits the cutter, and never substitutes the stale local value.
 */
import { createElement as h } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ContextGauge } from "@prismshadow/penguin-library-session/web/chat/context-gauge";
import type { SessionContextResponse } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { button, click, dialogs, field, mount, type, unmountAll, waitFor } from "./helpers/dom";
import { json, stubFetch } from "./helpers/fetch";

const TIERED_PRICING = {
  input: 2,
  cacheRead: 0.2,
  cacheWrite: 2,
  output: 12,
  tiers: [{ abovePromptTokens: 200_000, input: 4, cacheRead: 0.4, output: 18 }],
};

function contextPayload(
  overrides: Partial<
    Pick<SessionContextResponse, "compactionThreshold" | "compactionThresholdMode">
  >,
): SessionContextResponse {
  return {
    systemPrompt: 2_000,
    toolDefs: 3_000,
    userMessages: 1_000,
    assistantMessages: 2_000,
    toolRequests: 1_000,
    toolResults: 1_000,
    total: 10_000,
    topTools: [],
    topFiles: [],
    contextClosed: false,
    compactionThreshold: 175_000,
    compactionThresholdMode: "automatic",
    ...overrides,
  };
}

describe("ContextGauge and ThresholdDialog", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("Given automatic mode on a tiered 1M model, When the panel opens, Then ring and panel report Auto 175k", async () => {
    stubFetch((req) =>
      req.path === "/api/sessions/s-auto/context"
        ? json(
            contextPayload({ compactionThreshold: 175_000, compactionThresholdMode: "automatic" }),
          )
        : json({}, 404),
    );
    await mount(
      h(ContextGauge, {
        now: 87_500,
        window: 1_000_000,
        pricing: TIERED_PRICING,
        compactionLimit: null,
        sessionId: "s-auto",
        agentName: "Helper",
      }),
    );

    const ring = document.querySelector<HTMLButtonElement>("button[aria-controls]")!;
    expect(ring.getAttribute("aria-label")).toContain("50%");
    expect(ring.getAttribute("aria-label")).toContain("87.5k/175k");

    await click(ring);
    await waitFor(() => document.body.textContent?.includes("Auto 175k") === true);
    expect(document.body.textContent).toContain("87.5k / 175k");
    expect(document.body.textContent).toContain("Auto 175k");
    expect(document.body.textContent).toContain("Max context 1M");
  });

  it("Given a manual threshold, When the user selects Use automatic or clears the dialog field, Then null is saved and the panel reloads to Auto", async () => {
    let mode: "manual" | "automatic" = "manual";
    stubFetch((req) =>
      req.path === "/api/sessions/s-manual/context"
        ? json(
            mode === "manual"
              ? contextPayload({ compactionThreshold: 256_000, compactionThresholdMode: "manual" })
              : contextPayload({
                  compactionThreshold: 175_000,
                  compactionThresholdMode: "automatic",
                }),
          )
        : json({}, 404),
    );
    const savedValues: Array<number | null> = [];
    await mount(
      h(ContextGauge, {
        now: 64_000,
        window: 1_000_000,
        pricing: TIERED_PRICING,
        compactionLimit: 256_000,
        sessionId: "s-manual",
        agentName: "Helper",
        onChangeCompactionLimit: async (val) => {
          savedValues.push(val);
          mode = val === null ? "automatic" : "manual";
        },
      }),
    );

    const ring = document.querySelector<HTMLButtonElement>("button[aria-controls]")!;
    await click(ring);
    await waitFor(() => document.body.textContent?.includes("Manual 256k") === true);

    await click(button("Manual 256k"));
    expect(dialogs()).toHaveLength(1);
    await click(button(en.chat.contextThresholdUseAutomatic));
    await waitFor(() => dialogs().length === 0);
    expect(savedValues).toEqual([null]);
    await waitFor(() => document.body.textContent?.includes("Auto 175k") === true);

    // Clearing the number input and clicking Save also commits null.
    await click(button("Auto 175k"));
    expect(dialogs()).toHaveLength(1);
    const input = field(en.chat.contextThresholdField);
    await type(input, "");
    await click(button(en.common.save));
    await waitFor(() => dialogs().length === 0);
    expect(savedValues).toEqual([null, null]);
  });

  it("Given disabled or unavailable server threshold, When the panel settles, Then stale local thresholds are never substituted", async () => {
    for (const reportedMode of ["disabled", null] as const) {
      stubFetch((req) =>
        req.path === "/api/sessions/s-off/context"
          ? json(
              contextPayload({
                compactionThreshold: null,
                compactionThresholdMode: reportedMode,
              }),
            )
          : json({}, 404),
      );
      await mount(
        h(ContextGauge, {
          now: 50_000,
          window: 1_000_000,
          pricing: TIERED_PRICING,
          compactionLimit: 175_000,
          sessionId: "s-off",
          agentName: "Helper",
        }),
      );

      const ring = document.querySelector<HTMLButtonElement>("button[aria-controls]")!;
      await click(ring);
      await waitFor(() => document.body.textContent?.includes("50k / 1M") === true);
      expect(document.querySelector('[role="slider"]')).toBeNull();
      expect(document.body.textContent).not.toContain("175k");
      if (reportedMode === "disabled") {
        expect(ring.getAttribute("aria-label")).toContain("50k/1M");
        expect(document.body.textContent).toContain(en.chat.contextThresholdDisabled);
      } else {
        expect(document.body.textContent).not.toContain(en.chat.contextThresholdDisabled);
      }
      await unmountAll();
    }
  });

  it("Given a manual threshold above the active model's window, When opening the dialog from the readout, Then the input preserves the stored manual value rather than the capped threshold", async () => {
    stubFetch((req) =>
      req.path === "/api/sessions/s-capped/context"
        ? json(contextPayload({ compactionThreshold: 175_000, compactionThresholdMode: "manual" }))
        : json({}, 404),
    );
    await mount(
      h(ContextGauge, {
        now: 50_000,
        window: 200_000,
        pricing: TIERED_PRICING,
        compactionLimit: 600_000,
        sessionId: "s-capped",
        agentName: "Helper",
        onChangeCompactionLimit: async () => undefined,
      }),
    );

    const ring = document.querySelector<HTMLButtonElement>("button[aria-controls]")!;
    await click(ring);
    await waitFor(() => document.body.textContent?.includes("Manual 175k") === true);

    await click(button("Manual 175k"));
    expect(dialogs()).toHaveLength(1);
    expect(field(en.chat.contextThresholdField).value).toBe("600000");
  });
});
