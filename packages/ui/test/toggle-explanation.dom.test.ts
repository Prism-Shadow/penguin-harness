// @vitest-environment jsdom
/**
 * A toggle's explanation is not on screen until its "?" is opened, in each shared toggle row
 * (ToggleRow in every frame, MenuToggleRow in a menu's footer, SettingRow holding a switch).
 *
 * - Given a toggle row with an explanation, the page shows its name and its switch, and none of
 *   the explanation; opening the "?" beside the name shows it.
 * - Given a menu toggle row, a tap on its name flips the switch, and opening the "?" does not.
 *
 * That a status line stays on screen is toggle-row.test.ts; where a hand-built toggle may not
 * put its explanation is the web app's toggle-explanation.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import type { ReactElement } from "react";
import { MenuToggleRow } from "../src/components/chat/menu-select/menu-toggle-row";
import { SettingRow } from "../src/components/forms/pref-row/pref-row";
import { Switch } from "../src/components/forms/switch/switch";
import { ToggleRow } from "../src/components/forms/toggle-row/toggle-row";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const NAME = "Upload original images";
const WHY = "Photos keep full size and quality, using more data.";

const onScreen = (text: string): boolean => document.body.textContent?.includes(text) ?? false;

const disclosure = () => document.querySelector<HTMLElement>(`[aria-label="More info: ${NAME}"]`)!;

async function open(button: HTMLElement): Promise<void> {
  await act(async () => {
    button.click();
  });
}

const rows: [string, ReactElement][] = [
  ...(["row", "plain", "card"] as const).map((variant): [string, ReactElement] => [
    `ToggleRow (${variant})`,
    createElement(ToggleRow, {
      variant,
      label: NAME,
      info: WHY,
      checked: false,
      onChange: () => {},
    }),
  ]),
  [
    "MenuToggleRow",
    createElement(MenuToggleRow, { label: NAME, info: WHY, checked: false, onChange: () => {} }),
  ],
  [
    "SettingRow with a switch",
    createElement(
      SettingRow,
      { title: NAME, info: WHY },
      createElement(Switch, { checked: false, onChange: () => {}, "aria-label": NAME }),
    ),
  ],
];

describe("a toggle's explanation", () => {
  it.each(rows)("%s: is not on screen until its '?' is opened", async (_, row) => {
    await mount(row);
    expect(onScreen(NAME)).toBe(true);
    expect(document.querySelector('[role="switch"]')).not.toBeNull();
    expect(onScreen(WHY)).toBe(false);
    await open(disclosure());
    expect(onScreen(WHY)).toBe(true);
  });
});

describe("a menu toggle row", () => {
  it("flips on a tap on its name, and stays put when its '?' is opened", async () => {
    const onChange = vi.fn();
    await mount(createElement(MenuToggleRow, { label: NAME, info: WHY, checked: false, onChange }));
    await open(disclosure());
    expect(onChange).not.toHaveBeenCalled();
    const name = [...document.querySelectorAll("label")].find((l) => l.textContent === NAME)!;
    await open(name);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
