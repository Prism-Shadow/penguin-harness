// @vitest-environment jsdom
/**
 * The account forms reached from Settings — changing one's password
 * (components/account/change-password-dialog.tsx) and adding a user
 * (library/auth/src/web/admin-users-page.tsx) — under the settings commit model.
 *
 * - Save is always pressable: pressed on an empty form it names each field under it and sends
 *   nothing; a mismatch is named under the confirmation on Save, then rechecked as it changes.
 * - Cancel with anything typed asks first: "keep editing" keeps the dialog and the typing,
 *   "discard" closes it. An untouched dialog closes at once.
 * - A refused password is named under its field and offers no report; a save the server could
 *   not complete is named there too, with 「[报告问题]」 after it, which opens its report.
 * - Add user's Create is always pressable: pressed empty it names the username and the password
 *   and sends nothing; a broken id is named under its box on Create.
 * - A list of users that can't be read says so in one notice, and Retry brings it.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { closeReport, reportStore } from "@prismshadow/penguin-ui";
import "./helpers/kit-beside";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { ChangePasswordDialog } from "../src/components/account/change-password-dialog";
import { AdminUsersSection } from "@prismshadow/penguin-library-auth/web/admin-users-page";
import { AuthProvider } from "../src/state/auth";
import { ADMIN_ME, adminSettingsServer } from "./helpers/admin-settings";
import { apiError, json, stubFetch } from "./helpers/fetch";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  type,
  unmountAll,
  waitFor,
} from "./helpers/dom";

/** The server behind the open form: its requests say whether anything was sent. */
let server: ReturnType<typeof adminSettingsServer>;
/** The writes the page has sent so far. */
const writes = () => server.fetch.requests.filter((r) => r.method !== "GET");

async function openChangePassword() {
  server = adminSettingsServer();
  const onClose = vi.fn();
  await mount(
    h(AuthProvider, null, h(ChangePasswordDialog, { open: true, onClose }), h(UnsavedPrompt)),
  );
  await waitFor(() => document.querySelector('input[type="password"]') !== null);
  return onClose;
}

describe("changing one's password", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("checks on Save: an empty form names each field, and nothing is sent", async () => {
    await openChangePassword();
    expect(button("Save").disabled).toBe(false);
    await click(button("Save"));
    expect(document.body.textContent).toContain(en.account.oldPasswordRequired);
    expect(document.body.textContent).toContain(en.account.newPasswordRequired);
    expect(document.body.textContent).toContain(en.account.confirmPasswordRequired);
    expect(writes()).toEqual([]);
  });

  it("names a mismatched confirmation on Save, and clears it once the two match", async () => {
    await openChangePassword();
    await type(field("Current password"), "old-secret");
    await type(field("New password"), "n3w-Secret!");
    await type(field("Confirm new password"), "n3w-Secret");
    expect(document.body.textContent).not.toContain(en.account.passwordMismatch);
    await click(button("Save"));
    expect(document.body.textContent).toContain(en.account.passwordMismatch);
    await type(field("Confirm new password"), "n3w-Secret!");
    expect(document.body.textContent).not.toContain(en.account.passwordMismatch);
  });

  it("asks before Cancel throws the typing away, and closes on discard", async () => {
    const onClose = await openChangePassword();
    await type(field("New password"), "n3w-Secret!");
    await click(button("Cancel"));
    await click(button("Keep editing"));
    expect(onClose).not.toHaveBeenCalled();
    expect(field("New password").value).toBe("n3w-Secret!");
    await click(button("Cancel"));
    await click(button("Discard changes"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes an untouched dialog at once", async () => {
    const onClose = await openChangePassword();
    await click(button("Cancel"));
    expect(hasButton("Discard changes")).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("names a refused password under its field alone, and a failed save with Report after it", async () => {
    // Two saves: the first is refused for the current password, the second fails on the server.
    const saves = [
      apiError(400, "password_mismatch", "Current password is incorrect."),
      apiError(500, "internal", "database is locked"),
    ];
    stubFetch((request) =>
      request.path === "/api/me"
        ? json(ADMIN_ME)
        : request.path === "/api/me/password" && saves.length > 0
          ? saves.shift()!
          : apiError(404, "not_found"),
    );
    await mount(h(AuthProvider, null, h(ChangePasswordDialog, { open: true, onClose: vi.fn() })));
    await waitFor(() => document.querySelector('input[type="password"]') !== null);
    await type(field("Current password"), "old-secret");
    await type(field("New password"), "n3w-Secret!");
    await type(field("Confirm new password"), "n3w-Secret!");
    /** What is said under the current password, through the field's own description. */
    const underCurrent = () =>
      document.getElementById(field("Current password").getAttribute("aria-describedby") ?? "");

    await click(button("Save"));
    await waitFor(() => underCurrent() !== null);
    expect(underCurrent()!.textContent).not.toBe("");
    expect(underCurrent()!.querySelector("[data-report-issue]")).toBeNull();

    await click(button("Save"));
    await waitFor(() => underCurrent()?.querySelector("[data-report-issue]") != null);
    await click(underCurrent()!.querySelector("[data-report-issue]")!);
    expect(reportStore.getState().open?.facts).toContainEqual(["Error code", "internal"]);
    closeReport();
  });
});

/**
 * d4 W3-01 (regression of d2-004 meeting d3 K3-04): the Users table never scrolls sideways by a
 * hair. The last ghost label ends on the Actions head's text edge (d2-004) because the head's end
 * padding is the small ghost button's inset and the actions cell has none — not because the
 * buttons are pulled past the cell, which overflowed the TableContainer by 4px and armed its full
 * end fade over 'Delete'. The phone's ⋯ cell keeps the kit's cell padding.
 */
describe("the users list", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("gives every account a row with its role and a menu of what can be done to it", async () => {
    stubFetch((request) => {
      if (request.path === "/api/me") return json(ADMIN_ME);
      if (request.path === "/api/admin/users") {
        return json({
          users: [
            { userId: "admin", isAdmin: true, createdAt: "2026-08-17T06:06:00Z" },
            { userId: "alice", isAdmin: false, createdAt: "2026-11-15T06:06:00Z" },
          ],
        });
      }
      return apiError(404, "not_found");
    });
    await mount(h(AuthProvider, null, h(AdminUsersSection), h(UnsavedPrompt)));
    await waitFor(() => hasButton(en.admin.rowActions("alice")));
    expect(hasButton(en.admin.rowActions("admin"))).toBe(true);
    expect(document.body.textContent).toContain(en.admin.roleAdmin);
    expect(document.body.textContent).toContain(en.admin.roleUser);
    expect(hasButton(en.admin.createUser)).toBe(true);
  });
});

/** The open dialog's button named `name` (the page's own add row has a "Create" too). */
function dialogButton(name: string): HTMLButtonElement {
  const found = [...dialogs()[0]!.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no dialog button named ${JSON.stringify(name)}`);
  return found;
}

describe("adding a user", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  it("checks on Create: an empty form names the username and password, and nothing is sent", async () => {
    server = adminSettingsServer();
    await mount(h(AuthProvider, null, h(AdminUsersSection), h(UnsavedPrompt)));
    await waitFor(() => document.body.textContent?.includes("Add user") === true);
    await click(button("Add user"));
    expect(dialogs()).toHaveLength(1);
    expect(dialogButton("Create").disabled).toBe(false);
    await click(dialogButton("Create"));
    expect(dialogs()[0]!.textContent).toContain(en.admin.usernameRequired);
    expect(dialogs()[0]!.textContent).toContain(en.admin.passwordRequired);
    expect(writes()).toEqual([]);
    expect(dialogs()).toHaveLength(1);
  });

  it("names a broken id on Create, not as it is typed", async () => {
    adminSettingsServer();
    await mount(h(AuthProvider, null, h(AdminUsersSection), h(UnsavedPrompt)));
    await waitFor(() => document.body.textContent?.includes("Add user") === true);
    await click(button("Add user"));
    await type(field("Username"), "Bad Name");
    await type(field("Initial password"), "s3cret-Pass");
    expect(field("Username").getAttribute("aria-invalid")).toBeNull();
    await click(dialogButton("Create"));
    expect(field("Username").getAttribute("aria-invalid")).toBe("true");
    await type(field("Username"), "alice");
    expect(field("Username").getAttribute("aria-invalid")).toBeNull();
  });
});

describe("the list of users", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(unmountAll);

  it("says that it can't be read, and Retry brings it", async () => {
    let down = true;
    stubFetch((request) => {
      if (request.path === "/api/me") return json(ADMIN_ME);
      if (request.path !== "/api/admin/users") return apiError(404, "not_found");
      return down ? apiError(500, "internal") : json({ users: [ADMIN_ME.user] });
    });
    const failed = () => document.querySelectorAll("[data-read-failed]").length;
    await mount(h(AuthProvider, null, h(AdminUsersSection)));
    await waitFor(() => failed() === 1);
    expect(document.body.textContent).toContain(en.readFailed.users);
    down = false;
    await click(button(en.common.retry));
    await waitFor(() => failed() === 0);
    expect(hasButton(en.admin.rowActions("admin"))).toBe(true);
  });
});
