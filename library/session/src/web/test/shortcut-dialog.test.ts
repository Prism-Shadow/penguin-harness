/** @vitest-environment jsdom */
/**
 * The shortcut editor follows the kit's Forms pattern: Save is pressable on an empty form, and
 * pressing it says under each field what is missing, puts the caret in the first one and sends
 * nothing; once both are filled, Save sends the trimmed draft.
 */
import { createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ShortcutDialog } from "@prismshadow/penguin-library-session/web/chat/shortcut-dialog";
import { S } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  field,
  mount,
  type,
  unmountAll,
} from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

const errors = () =>
  [...document.querySelectorAll('[data-slot="field-error"]')].map((e) => e.textContent);

it("checks on Save: an empty form says what is missing and sends nothing", async () => {
  const onSave = vi.fn(async () => true);
  await mount(
    h(ShortcutDialog, { opening: { id: null, title: "", prompt: "" }, onClose: () => {}, onSave }),
  );
  expect(errors()).toEqual([]);
  const save = button(S.common.save);
  expect(save.disabled).toBe(false);

  await click(save);
  expect(onSave).not.toHaveBeenCalled();
  expect(errors()).toEqual([S.chat.shortcuts.titleRequired, S.chat.shortcuts.promptRequired]);
  expect(document.activeElement).toBe(field(S.chat.shortcuts.titleLabel));

  // After the first Save a field is rechecked as it changes.
  await type(field(S.chat.shortcuts.titleLabel), "Weekly report");
  expect(errors()).toEqual([S.chat.shortcuts.promptRequired]);
  await type(field(S.chat.shortcuts.promptLabel), "Summarize the week.");
  expect(errors()).toEqual([]);

  await click(button(S.common.save));
  expect(onSave).toHaveBeenCalledExactlyOnceWith({
    id: null,
    title: "Weekly report",
    prompt: "Summarize the week.",
  });
});
