// @vitest-environment jsdom
/**
 * The approval band (src/components/chat/approval-block/approval-block.tsx): what a tool call
 * waiting on a person shows under its row. What the card around it renders while collapsed is
 * the tool-call card's test.
 *
 * - The band names its tone in the notice hook's words and declares itself a tone surface, so a
 *   custom background thins its amber the way it thins a notice's (how is the stylesheet's,
 *   wallpaper.css, checked in a browser).
 * - Pressing Allow or Deny hands that decision to the caller once, and both buttons hold still
 *   until the caller has settled it.
 * - A call a command-policy rule sent to a person says so, with its explanation on hover; a call
 *   the approval mode sent says nothing extra.
 */
import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApprovalBlock,
  ApprovalButtons,
} from "../src/components/chat/approval-block/approval-block";
import type { ApprovalChoice } from "../src/components/chat/approval-block/approval-block";
import { button, click, mount, unmountAll } from "./helpers/dom";

const labels = { allow: "Allow", deny: "Deny" };

afterEach(async () => {
  await unmountAll();
});

describe("ApprovalBlock", () => {
  it("names its tone as a notice does and declares itself a tone surface", async () => {
    const { container } = await mount(
      createElement(ApprovalBlock, {
        name: "Run command",
        preview: "$ ls -la",
        onDecide: async () => {},
        labels,
      }),
    );
    const root = container.firstElementChild;
    expect(root?.getAttribute("data-wallpaper-surface")).toBe("tone");
    expect(root?.getAttribute("data-tone")).toBe("warning");
  });

  it("says why a call waits when a command-policy rule, not the approval mode, sent it", async () => {
    const asked = await mount(
      createElement(ApprovalBlock, {
        name: "Run command",
        preview: "$ gh pr merge 7",
        onDecide: async () => {},
        labels,
        reason: {
          text: "Confirmation required by command-policy rule gh-pr-merge-close",
          hint: "This rule asks a person every time.",
        },
      }),
    );
    expect(asked.container.textContent).toContain(
      "Confirmation required by command-policy rule gh-pr-merge-close",
    );
    expect(
      asked.container.querySelector('[data-tooltip="This rule asks a person every time."]'),
    ).not.toBeNull();
    await asked.unmount();

    // Without a reason no line (and so no hover explanation) is drawn.
    const plain = await mount(
      createElement(ApprovalBlock, {
        name: "Run command",
        preview: "$ gh pr merge 7",
        onDecide: async () => {},
        labels,
      }),
    );
    expect(plain.container.querySelector("[data-tooltip]")).toBeNull();
  });

  it.each(["allow", "deny"] as const)(
    "hands %s to the caller once, and holds both buttons still until it settles",
    async (choice) => {
      let done!: () => void;
      const onDecide = vi.fn<(decision: ApprovalChoice) => Promise<void>>(
        () =>
          new Promise<void>((resolve) => {
            done = resolve;
          }),
      );
      await mount(createElement(ApprovalButtons, { onDecide, labels }));
      const allow = button(labels.allow);
      const deny = button(labels.deny);
      expect([allow.disabled, deny.disabled]).toEqual([false, false]);

      await click(choice === "allow" ? allow : deny);

      expect(onDecide).toHaveBeenCalledTimes(1);
      expect(onDecide).toHaveBeenCalledWith(choice);
      expect([allow.disabled, deny.disabled]).toEqual([true, true]);

      await act(async () => {
        done();
        for (let i = 0; i < 3; i++) await Promise.resolve();
      });

      expect([allow.disabled, deny.disabled]).toEqual([false, false]);
      expect(onDecide).toHaveBeenCalledTimes(1);
    },
  );
});
