// @vitest-environment jsdom
/**
 * A typed form's draft against its baseline (`useFormDraft`), a dialog's guarded close
 * (`useGuardedClose`) and a page's save in flight (`useSaving`), from the shared UI package,
 * driven through a rendered form.
 *
 * - Typing makes the form dirty; typing the stored value back makes it clean again, and so does
 *   a value that differs only in what Save would normalise away (surrounding spaces).
 * - A cleared number is a different value from the stored one: dirty.
 * - Reset puts the stored value back; a successful save's adopt makes the answer the new
 *   baseline, clean.
 * - A save's answer leaves what was typed since it was sent, dirty against the new baseline, also
 *   when the page takes the answer over before the form does.
 * - A reload of the stored value re-seeds a clean draft, and keeps a dirty one while moving
 *   its baseline.
 * - A dirty form is registered for every leave to find, and only while dirty.
 * - A dialog's guarded close asks about the dialog's own form alone: a dirty form on the page
 *   beneath neither holds the close nor gets discarded by it.
 * - While the dialog's save is in flight (`locked`), Esc, the ×, the scrim and Cancel do nothing;
 *   once the save has failed, the close asks again.
 * - A dialog whose page saves on its own: while the page's save is in flight in the dialog's
 *   scope (`useSaving`), Esc, the × and the scrim do nothing; once the save has failed, the close
 *   asks again.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Fragment, createElement as h, useState } from "react";
import {
  Modal,
  hasUnsaved,
  useFormDraft,
  useGuardedClose,
  useSaving,
} from "@prismshadow/penguin-ui";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  pressEscape,
  pressScrim,
  run,
  type,
  unmountAll,
} from "./helpers/dom";

/** What Save would send for a whole-MB limit: the trimmed number, or null for a cleared box. */
const limit = (text: string) => (text.trim() === "" ? null : Number(text.trim()));

function LimitForm({ stored }: { stored: string }) {
  const form = useFormDraft(stored, { normalize: limit });
  return h(
    "div",
    null,
    h("input", {
      "aria-label": "Limit",
      value: form.draft,
      onChange: (e: { target: { value: string } }) => form.setDraft(e.target.value),
    }),
    h("p", { "data-testid": "state" }, form.dirty ? "dirty" : "clean"),
    h("p", { "data-testid": "baseline" }, form.baseline),
    h("button", { type: "button", onClick: form.reset }, "Reset"),
    h(
      "button",
      { type: "button", onClick: () => form.adopt(limit(form.draft)!.toString()) },
      "Save",
    ),
  );
}

const state = () => document.querySelector('[data-testid="state"]')!.textContent;
const baseline = () => document.querySelector('[data-testid="baseline"]')!.textContent;

describe("a form's draft", () => {
  afterEach(async () => {
    await unmountAll();
  });

  it("is dirty once typed in, and clean again once the stored value is typed back", async () => {
    await mount(h(LimitForm, { stored: "100" }));
    expect(state()).toBe("clean");
    await type(field("Limit"), "120");
    expect(state()).toBe("dirty");
    await type(field("Limit"), "100");
    expect(state()).toBe("clean");
    await type(field("Limit"), " 100 ");
    expect(state()).toBe("clean");
  });

  it("counts a cleared number as a change", async () => {
    await mount(h(LimitForm, { stored: "100" }));
    await type(field("Limit"), "");
    expect(state()).toBe("dirty");
  });

  it("goes back to the stored value on reset, and takes a save's answer as the new baseline", async () => {
    await mount(h(LimitForm, { stored: "100" }));
    await type(field("Limit"), "120");
    await click(button("Reset"));
    expect(field("Limit").value).toBe("100");
    expect(state()).toBe("clean");
    await type(field("Limit"), " 150");
    await click(button("Save"));
    expect(field("Limit").value).toBe("150");
    expect(baseline()).toBe("150");
    expect(state()).toBe("clean");
  });

  /** Saves "sent", with `since` typed meanwhile; the page takes the answer over before the form does. */
  async function saveWith(since: string, answer: string | null, stored = "old") {
    let form!: ReturnType<typeof useFormDraft<string>>;
    const Form = ({ value }: { value: string }) => {
      form = useFormDraft(value);
      return null;
    };
    const page = await mount(h(Form, { value: stored }));
    await run(() => form.setDraft("sent"));
    let respond = () => {};
    let saved!: Promise<void>;
    await run(() => {
      saved = form.save(async (draft) => {
        expect(draft).toBe("sent");
        await new Promise<void>((resolve) => (respond = resolve));
        return answer;
      });
    });
    await run(() => form.setDraft(since));
    expect(form.dirty).toBe(true);
    if (answer !== null) await page.rerender(h(Form, { value: answer }));
    await run(async () => {
      respond();
      await saved;
    });
    return [form.draft, form.baseline, form.dirty];
  }

  it("keeps what was typed while a save ran, the old stored value and nothing included", async () => {
    expect(await saveWith("sent, and more", "Sent")).toEqual(["sent, and more", "Sent", true]);
    expect(await saveWith("old", "Sent")).toEqual(["old", "Sent", true]);
    expect(await saveWith("", "Sent", "")).toEqual(["", "Sent", true]);
  });

  it("takes a save's answer when nothing was typed since, and nothing from a refused one", async () => {
    expect(await saveWith("sent", "Sent")).toEqual(["Sent", "Sent", false]);
    expect(await saveWith("sent", null)).toEqual(["sent", "old", true]);
  });

  it("follows a reload while clean, and keeps the typed text while dirty", async () => {
    const page = await mount(h(LimitForm, { stored: "100" }));
    await page.rerender(h(LimitForm, { stored: "110" }));
    expect(field("Limit").value).toBe("110");
    expect(state()).toBe("clean");
    await type(field("Limit"), "200");
    await page.rerender(h(LimitForm, { stored: "120" }));
    expect(field("Limit").value).toBe("200");
    expect(baseline()).toBe("120");
    await type(field("Limit"), "120");
    expect(state()).toBe("clean");
  });

  it("is registered for every leave to find while it is dirty, and only then", async () => {
    await mount(h(LimitForm, { stored: "100" }));
    expect(hasUnsaved()).toBe(false);
    await type(field("Limit"), "120");
    expect(hasUnsaved()).toBe(true);
    await type(field("Limit"), "100");
    expect(hasUnsaved()).toBe(false);
  });
});

/** A page with a typed field of its own and a record dialog holding another. */
function PageWithDialog({ onClose }: { onClose: () => void }) {
  const page = useFormDraft("page text");
  const [open, setOpen] = useState(true);
  return h(
    "div",
    null,
    h("input", {
      "aria-label": "Page field",
      value: page.draft,
      onChange: (e: { target: { value: string } }) => page.setDraft(e.target.value),
    }),
    open &&
      h(RecordDialog, {
        onClose: () => {
          setOpen(false);
          onClose();
        },
      }),
  );
}

function RecordDialog({ onClose }: { onClose: () => void }) {
  const form = useFormDraft("");
  const requestClose = useGuardedClose(onClose, form.scope);
  return h(Modal, {
    open: true,
    title: "New key",
    onClose: requestClose,
    children: h("input", {
      "aria-label": "Key",
      value: form.draft,
      onChange: (e: { target: { value: string } }) => form.setDraft(e.target.value),
    }),
  });
}

/** A record dialog whose Save waits on `write`, closing once it lands and staying open if it fails. */
function SavingDialog({ onClose, write }: { onClose: () => void; write: () => Promise<void> }) {
  const form = useFormDraft("");
  const [busy, setBusy] = useState(false);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const save = async () => {
    setBusy(true);
    try {
      await write();
      onClose();
    } catch {
      // A refused save keeps the dialog open and its form dirty.
    } finally {
      setBusy(false);
    }
  };
  return h(Modal, {
    open: true,
    title: "New key",
    onClose: requestClose,
    footer: h(
      Fragment,
      null,
      h("button", { type: "button", onClick: requestClose }, "Cancel"),
      h("button", { type: "button", onClick: () => void save() }, "Save"),
    ),
    children: h("input", {
      "aria-label": "Key",
      value: form.draft,
      onChange: (e: { target: { value: string } }) => form.setDraft(e.target.value),
    }),
  });
}

/** The scope a dialog shares with the pages inside it, as the Settings dialog does. */
const SHELL = "shell";

/** A dialog around a page that saves on its own: the dialog cannot see the page's save. */
function ShellDialog({ onClose, write }: { onClose: () => void; write: () => Promise<void> }) {
  const requestClose = useGuardedClose(onClose, SHELL);
  return h(Modal, {
    open: true,
    title: "Settings",
    onClose: requestClose,
    children: h(SavingPage, { write }),
  });
}

/** A page whose Save waits on `write`, holding its dialog's close while it does. */
function SavingPage({ write }: { write: () => Promise<void> }) {
  const form = useFormDraft("", { scope: SHELL });
  const [busy, setBusy] = useState(false);
  useSaving(busy, SHELL);
  const save = async () => {
    setBusy(true);
    try {
      await write();
      form.adopt(form.draft);
    } catch {
      // A refused save keeps the page's form dirty.
    } finally {
      setBusy(false);
    }
  };
  return h(
    Fragment,
    null,
    h("input", {
      "aria-label": "Address",
      value: form.draft,
      onChange: (e: { target: { value: string } }) => form.setDraft(e.target.value),
    }),
    h("button", { type: "button", onClick: () => void save() }, "Save"),
  );
}

/** A write that waits until the test refuses it. */
function pendingWrite() {
  let refuse = (): void => {};
  const write = () =>
    new Promise<void>((_, reject) => {
      refuse = () => reject(new Error("refused"));
    });
  return { write, refuse: () => refuse() };
}

describe("a dialog's guarded close", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("asks about its own form alone, and leaves the page's draft untouched", async () => {
    const onClose = vi.fn();
    await mount(h("div", null, h(PageWithDialog, { onClose }), h(UnsavedPrompt)));
    await type(field("Page field"), "edited on the page");
    // The dialog itself is clean: Escape closes it without a question about the page.
    await pressEscape();
    expect(hasButton("Discard changes")).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialogs()).toEqual([]);
    expect(field("Page field").value).toBe("edited on the page");
    expect(hasUnsaved()).toBe(true);
  });

  it("asks while its own form is dirty, and discarding resets only that form", async () => {
    const onClose = vi.fn();
    await mount(h("div", null, h(PageWithDialog, { onClose }), h(UnsavedPrompt)));
    await type(field("Page field"), "edited on the page");
    await type(field("Key"), "OPENAI_API_KEY");
    await pressEscape();
    expect(hasButton("Discard changes")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    await click(button("Discard changes"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(field("Page field").value).toBe("edited on the page");
  });

  it("does nothing on Esc, the ×, the scrim or Cancel while its save is in flight", async () => {
    const onClose = vi.fn();
    const { write } = pendingWrite();
    await mount(h("div", null, h(SavingDialog, { onClose, write }), h(UnsavedPrompt)));
    await type(field("Key"), "OPENAI_API_KEY");
    await click(button("Save"));
    await pressEscape();
    await click(button("Close"));
    await pressScrim();
    await click(button("Cancel"));
    expect(hasButton("Discard changes")).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogs()).toHaveLength(1);
  });

  it("asks again once its save has failed", async () => {
    const onClose = vi.fn();
    const { write, refuse } = pendingWrite();
    await mount(h("div", null, h(SavingDialog, { onClose, write }), h(UnsavedPrompt)));
    await type(field("Key"), "OPENAI_API_KEY");
    await click(button("Save"));
    await run(refuse);
    await pressEscape();
    expect(hasButton("Discard changes")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does nothing while a page's save is in flight in its scope, and asks again once it failed", async () => {
    const onClose = vi.fn();
    const { write, refuse } = pendingWrite();
    await mount(h("div", null, h(ShellDialog, { onClose, write }), h(UnsavedPrompt)));
    await type(field("Address"), "http://proxy.local:3128");
    await click(button("Save"));
    // One close at a time: a prompt opened by one would be answered by a later press on its scrim.
    for (const close of [pressEscape, () => click(button("Close")), pressScrim]) {
      await close();
      expect(hasButton("Discard changes")).toBe(false);
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogs()).toHaveLength(1);

    await run(refuse);
    await pressEscape();
    expect(hasButton("Discard changes")).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});
