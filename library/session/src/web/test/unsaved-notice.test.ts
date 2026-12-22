// @vitest-environment jsdom
/**
 * The line above the composer of a conversation whose Trace the disk refuses: it says why the
 * conversation is not being saved, in the page's language.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { UnsavedNotice } from "@prismshadow/penguin-library-session/web/chat/unsaved-notice";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(async () => {
  await unmountAll();
  setActiveStrings(zh);
});

it("names the reason", async () => {
  const since = "2026-12-23T00:00:00.000Z";
  for (const strings of [en, zh]) {
    setActiveStrings(strings);
    for (const reason of ["disk_full", "no_permission", "other"] as const) {
      await mount(h(UnsavedNotice, { unsaved: { reason, since } }));
      expect(document.querySelector('[role="status"]')?.textContent).toBe(
        strings.chat.unsaved[reason],
      );
      await unmountAll();
    }
  }
});
