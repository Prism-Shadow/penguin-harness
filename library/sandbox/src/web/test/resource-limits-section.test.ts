// @vitest-environment jsdom
import { createElement } from "react";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { ResourceLimitsSection } from "@prismshadow/penguin-library-sandbox/web";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import {
  adminSettingsServer,
  readSettings,
  STORED_SETTINGS,
} from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  field,
  mount,
  run,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("preserves stored limits, rejects invalid values, and saves just the edited limit", async () => {
  const server = adminSettingsServer({ ...STORED_SETTINGS, terminalMaxOpen: 7, browserMaxOpen: 9 });
  await mount(createElement(ResourceLimitsSection, { read: readSettings }));
  const terminal = () => field("Maximum active terminals per user");
  const browser = () => field("Maximum pages per built-in browser backend");
  await waitFor(() => terminal().value === "7");
  expect(browser().value).toBe("9");
  expect(button("Save").disabled).toBe(true);
  // Past the safe integers is no longer typed and rejected: the kit's NumberInput holds the
  // value at Number.MAX_SAFE_INTEGER, so it can never be sent.
  // Checked on Save: the first press names the value, and nothing is sent; after it, each
  // value is rechecked as it is typed.
  await type(terminal(), "0");
  expect(terminal().getAttribute("aria-invalid")).toBeNull();
  await click(button("Save"));
  expect(terminal().getAttribute("aria-invalid")).toBe("true");
  expect(server.puts()).toEqual([]);
  for (const invalid of ["", "-1", "1.5"]) {
    await type(terminal(), invalid);
    expect(terminal().getAttribute("aria-invalid")).toBe("true");
    await click(button("Save"));
    expect(server.puts()).toEqual([]);
  }
  await type(terminal(), "8");
  await click(button("Save"));
  expect(server.puts()).toEqual([{ terminalMaxOpen: 8 }]);
  expect(browser().value).toBe("9");
  expect(hasUnsaved()).toBe(false);
  // Typing ends when the box loses focus, as it does when Restore is pressed: the kit's
  // NumberInput keeps the typed text until then.
  await run(() => {
    terminal().focus();
    terminal().blur();
  });
  await click(button("Restore defaults"));
  expect(terminal().value).toBe("12");
  expect(browser().value).toBe("20");
  expect(server.puts()).toHaveLength(1);
  server.refuseNext(400, "invalid_resource_limit");
  await click(button("Save"));
  expect(hasUnsaved()).toBe(true);
  await click(button("Save"));
  expect(server.stored()).toMatchObject({ terminalMaxOpen: 12, browserMaxOpen: 20 });
  expect(hasUnsaved()).toBe(false);
  expect(button("Restore defaults").disabled).toBe(true);
});

it("says what is wrong with a box on Save, not as it is left", async () => {
  adminSettingsServer({ ...STORED_SETTINGS, terminalMaxOpen: 7, browserMaxOpen: 9 });
  await mount(createElement(ResourceLimitsSection, { read: readSettings }));
  const terminal = () => field("Maximum active terminals per user");
  await waitFor(() => terminal().value === "7");
  await run(() => terminal().focus());
  await type(terminal(), "0");
  expect(terminal().getAttribute("aria-invalid")).toBeNull();
  await run(() => terminal().blur());
  expect(terminal().value).toBe("0");
  expect(terminal().getAttribute("aria-invalid")).toBeNull();
  await click(button("Save"));
  expect(terminal().getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(terminal());
  // The other box is not at fault.
  expect(
    field("Maximum pages per built-in browser backend").getAttribute("aria-invalid"),
  ).toBeNull();
});
