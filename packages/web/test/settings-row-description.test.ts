// @vitest-environment jsdom
/**
 * A Settings row's lines describe its control for assistive technology.
 *
 * - Given a switch row with a description and a status, the switch's accessible description is the
 *   description, then the status.
 * - Given a select row with a description, the select's trigger is described by it.
 * - Given a row with no lines, its control carries no `aria-describedby`.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  SettingsSelectRow,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { mount, unmountAll } from "./helpers/dom";

/** The text the ids in `aria-describedby` point at, joined as a screen reader reads them. */
function accessibleDescription(el: Element | null): string | null {
  const ids = el?.getAttribute("aria-describedby");
  if (ids === null || ids === undefined) return null;
  return ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

describe("a settings row's description", () => {
  afterEach(async () => {
    await unmountAll();
  });

  it("describes a switch by the row's description and status", async () => {
    await mount(
      h(SettingsSwitchRow, {
        label: "Tool short names",
        description: "Only built-in tools take short names.",
        status: "Held by the server.",
        checked: true,
        onChange: () => {},
      }),
    );
    expect(accessibleDescription(document.querySelector('[role="switch"]'))).toBe(
      "Only built-in tools take short names. Held by the server.",
    );
  });

  it("describes a select by the row's description", async () => {
    await mount(
      h(SettingsSelectRow<"a" | "b">, {
        label: "Mode",
        description: "Applies to new chats.",
        value: "a",
        options: [
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ],
        onChange: () => {},
      }),
    );
    expect(accessibleDescription(document.querySelector('[data-slot="select-trigger"]'))).toBe(
      "Applies to new chats.",
    );
  });

  it("adds no description to a row without lines", async () => {
    await mount(h(SettingsSwitchRow, { label: "Plain", checked: false, onChange: () => {} }));
    expect(document.querySelector('[role="switch"]')?.hasAttribute("aria-describedby")).toBe(false);
  });
});
