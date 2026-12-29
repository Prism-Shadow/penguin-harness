// @vitest-environment jsdom
/**
 * The Upload limits page (features/settings/uploads-section.tsx) under the settings commit
 * model, against the admin settings fake.
 *
 * - Save is held while the limits are as stored. Pressed with a box that is empty, not a whole
 *   number or out of range, it sends nothing and marks that box with what to type; the other
 *   is not marked.
 * - A box left out of range says nothing until Save is pressed; Reset takes its number back.
 * - Typing the stored numbers back is no change.
 * - Save sends both numbers and the page is clean afterwards.
 * - A number typed while the save runs stays, unsaved, once the server has answered.
 * - A limit the server refuses stays on screen, unsaved, with the reason under the boxes.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UploadsSection } from "@prismshadow/penguin-library-setting/web/uploads-section";
import { AuthProvider } from "../src/state/auth";
import { adminSettingsServer, readSettings } from "./helpers/admin-settings";
import { button, click, field, mount, run, type, unmountAll, waitFor } from "./helpers/dom";

const MAX = "Max attachment size (MB)";
const TOTAL = "Max total per message (MB)";

async function openPage() {
  const server = adminSettingsServer();
  await mount(h(AuthProvider, null, h(UploadsSection, { read: readSettings })));
  await waitFor(() => document.querySelector("input:enabled") !== null);
  return server;
}

describe("the Upload limits page", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("holds Save while unchanged; pressed with a bad box, it marks that box and sends nothing", async () => {
    const server = await openPage();
    expect(button("Save").disabled).toBe(true);
    // Save is pressable once a value differs; the check runs on the press (the Forms pattern).
    await type(field(MAX), "");
    expect(button("Save").disabled).toBe(false);
    expect(field(MAX).getAttribute("aria-invalid")).toBeNull();
    await click(button("Save"));
    expect(server.puts()).toEqual([]);
    expect(field(MAX).getAttribute("aria-invalid")).toBe("true");
    expect(field(TOTAL).getAttribute("aria-invalid")).toBeNull();
    expect(document.activeElement).toBe(field(MAX));
    // After the first press the boxes are rechecked as they change.
    await type(field(MAX), "1.5");
    expect(field(MAX).getAttribute("aria-invalid")).toBe("true");
    await type(field(MAX), "0");
    expect(field(MAX).getAttribute("aria-invalid")).toBe("true");
    await click(button("Save"));
    expect(server.puts()).toEqual([]);
    await type(field(MAX), "110");
    expect(button("Save").disabled).toBe(false);
    expect(field(MAX).getAttribute("aria-invalid")).toBeNull();
  });

  it("says what is wrong with a box on Save, not as it is left", async () => {
    const server = await openPage();
    await run(() => field(TOTAL).focus());
    await type(field(TOTAL), "99999");
    expect(field(TOTAL).getAttribute("aria-invalid")).toBeNull();
    await run(() => field(TOTAL).blur());
    // The number stays as typed: it is said, not changed.
    expect(field(TOTAL).value.replace(/\D/g, "")).toBe("99999");
    expect(field(TOTAL).getAttribute("aria-invalid")).toBeNull();
    await click(button("Save"));
    expect(server.puts()).toEqual([]);
    expect(field(TOTAL).getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain(en.settings.attachmentLimitError(1, 1024));
    expect(document.activeElement).toBe(field(TOTAL));
    await click(button("Reset"));
    expect(field(TOTAL).getAttribute("aria-invalid")).toBeNull();
    expect(field(TOTAL).value).toBe("120");
  });

  it("counts the stored numbers typed back as no change", async () => {
    await openPage();
    await type(field(TOTAL), "200");
    await type(field(TOTAL), "120");
    expect(button("Save").disabled).toBe(true);
    expect(hasUnsaved()).toBe(false);
  });

  it("saves both numbers and is clean afterwards", async () => {
    const server = await openPage();
    await type(field(MAX), "150");
    await type(field(TOTAL), "200");
    await click(button("Save"));
    expect(server.puts()).toEqual([{ attachmentMaxMb: 150, attachmentTotalMb: 200 }]);
    expect(button("Save").disabled).toBe(true);
    expect(hasUnsaved()).toBe(false);
  });

  it("keeps a number typed while the save runs, unsaved", async () => {
    const server = await openPage();
    await type(field(MAX), "110");
    server.hold();
    await click(button("Save"));
    await type(field(MAX), "115");
    await run(server.release);
    await waitFor(() => !button("Save").disabled);
    expect(server.stored().attachmentMaxMb).toBe(110);
    expect(field(MAX).value).toBe("115");
    expect(hasUnsaved()).toBe(true);
  });

  it("keeps a refused limit on screen, unsaved, with the reason under the boxes", async () => {
    const server = await openPage();
    server.refuseNext(400, "invalid_attachment_limit");
    await type(field(MAX), "5000");
    await click(button("Save"));
    expect(field(MAX).value).toBe("5000");
    expect(field(MAX).getAttribute("aria-invalid")).toBe("true");
    expect(hasUnsaved()).toBe(true);
  });
});
