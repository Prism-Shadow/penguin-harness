// @vitest-environment jsdom
/**
 * The composer notice after a refusal hand-off (features/chat/refused-handoff-notice.tsx): one
 * sentence of advice as its body, and Details as a press for the alert's action row.
 *
 * - The body is one sentence saying what happened and what to change; it holds no press and none
 *   of the provider's own words, which stay behind Details.
 * - Given a details handler, Details is one press that opens the failure's details once.
 * - Given no details handler (a host without the failure dialog), there is no Details press.
 * In both languages.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RefusedHandoffDetails,
  RefusedHandoffNotice,
} from "@prismshadow/penguin-library-session/web/chat/refused-handoff-notice";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

describe.each([
  ["zh", zh],
  ["en", en],
] as const)("the refusal hand-off notice (%s)", (_locale, dict) => {
  afterEach(async () => {
    await unmountAll();
    setActiveStrings(zh);
  });

  it("says what happened and what to change in one sentence, with no press and no provider words", async () => {
    setActiveStrings(dict);
    const { container } = await mount(h(RefusedHandoffNotice));
    const advice = container.querySelector<HTMLElement>('[data-slot="advice"]');
    expect(advice?.textContent).toBe(dict.chat.contextRefusedHandoff.advice);
    expect(advice?.textContent?.trim()).toMatch(/[.。]$/);
    expect(advice?.textContent).not.toMatch(/\d{3}|tokens/);
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("Details opens the failure's details", async () => {
    setActiveStrings(dict);
    const onDetails = vi.fn();
    const { container } = await mount(h(RefusedHandoffDetails, { onDetails }));
    const details = container.querySelector<HTMLButtonElement>("[data-failure-details]");
    expect(details).not.toBeNull();
    expect(details!.textContent).toBe(dict.chat.failureReport.open);
    await click(details!);
    expect(onDetails).toHaveBeenCalledTimes(1);
  });

  it("without a details handler there is no Details press", async () => {
    setActiveStrings(dict);
    const { container } = await mount(h(RefusedHandoffDetails, {}));
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});
