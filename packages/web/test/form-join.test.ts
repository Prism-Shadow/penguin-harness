// @vitest-environment jsdom
/**
 * A dialog that holds a form of the kit beside one of the old library (lib/unsaved/join-forms.ts):
 * its close asks once and settles both, and a save of either holds it.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createElement as h, type ChangeEvent } from "react";
import * as kit from "@prismshadow/penguin-kit";
import * as old from "@prismshadow/penguin-ui";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { button, click, dialogs, field, mount, type, unmountAll } from "./helpers/dom";

const LIBRARIES = { kit, old };

function Form({ from, saving }: { from: "kit" | "old"; saving?: boolean }) {
  const { useFormDraft, useSaving } = LIBRARIES[from];
  const form = useFormDraft("stored", { scope: "dialog" });
  useSaving(saving ?? false, "dialog");
  return h("input", {
    "aria-label": from,
    value: form.draft,
    onChange: (e: ChangeEvent<HTMLInputElement>) => form.setDraft(e.target.value),
  });
}

function Close({ from, onClose }: { from: "kit" | "old"; onClose: () => void }) {
  return h(
    "button",
    { type: "button", onClick: LIBRARIES[from].useGuardedClose(onClose, "dialog") },
    "Close",
  );
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it.each(["kit", "old"] as const)("the %s close finds both forms and asks once", async (from) => {
  const onClose = vi.fn();
  await mount(
    h(
      "div",
      null,
      h(Form, { from: "kit" }),
      h(Form, { from: "old" }),
      h(Close, { from, onClose }),
      h(UnsavedPrompt),
    ),
  );
  await type(field("kit"), "one");
  await type(field("old"), "two");
  await click(button("Close"));
  expect(dialogs()).toHaveLength(1);
  expect(onClose).not.toHaveBeenCalled();
  await click(button("Discard changes"));
  expect(onClose).toHaveBeenCalledOnce();
  expect([field("kit").value, field("old").value]).toEqual(["stored", "stored"]);
  expect([kit.hasUnsaved(), old.hasUnsaved()]).toEqual([false, false]);
});

it.each([
  ["kit", "old"],
  ["old", "kit"],
] as const)("a save of the %s form holds the %s close", async (saves, closes) => {
  const onClose = vi.fn();
  await mount(
    h(
      "div",
      null,
      h(Form, { from: saves, saving: true }),
      h(Close, { from: closes, onClose }),
      h(UnsavedPrompt),
    ),
  );
  await type(field(saves), "one");
  await click(button("Close"));
  expect(dialogs()).toHaveLength(0);
  expect(onClose).not.toHaveBeenCalled();
});
