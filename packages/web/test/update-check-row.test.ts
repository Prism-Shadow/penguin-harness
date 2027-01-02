// @vitest-environment jsdom
/**
 * "Check for updates automatically" on Settings → General (library/setting/src/web/
 * update-check-row.tsx), against the server's desktop routes.
 *
 * - In the desktop app's window the switch shows what the shell says, and turning it off tells the
 *   shell; a refusal puts it back.
 * - Held off by the environment, it is off, cannot be turned on, and says what holds it.
 * - It is absent in a browser, and in a desktop window whose shell has no such switch.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DesktopUpdateStatus, MeResponse } from "@prismshadow/penguin-server/api";
import { ADMIN_ME } from "./helpers/admin-settings";
import { click, mount, settle, unmountAll, waitFor } from "./helpers/dom";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { UpdateCheckRow } from "@prismshadow/penguin-library-setting/web/update-check-row";
import { resetDesktopUpdateForTest } from "../src/lib/use-desktop-update";
import { resetUpdateFlowForTest } from "../src/lib/use-update-flow";
import { resetVersionInfoForTest } from "../src/lib/use-version-info";
import { apiError, json, stubFetch } from "./helpers/fetch";

const DESKTOP_ME: MeResponse = { ...ADMIN_ME, sessionVia: "desktop" };

/** The row on its own page, with the shell's snapshot read once as the app does on load. */
async function open(
  autoCheck: DesktopUpdateStatus["autoCheck"],
  { me = DESKTOP_ME, refuse = false } = {},
) {
  const status: DesktopUpdateStatus = { appVersion: "0.2.23", state: "idle", seq: 1 };
  if (autoCheck !== undefined) status.autoCheck = autoCheck;
  const fetch = stubFetch((request) => {
    if (request.path === "/api/me") return json(me);
    if (request.path === "/api/desktop/update") return json({ status, linked: true });
    if (request.path === "/api/desktop/update/auto-check") {
      return refuse ? apiError(503, "shell_unreachable") : json({}, 202);
    }
    return apiError(404, "not_found");
  });
  resetUpdateFlowForTest();
  resetDesktopUpdateForTest();
  resetVersionInfoForTest();
  localStorage.setItem("penguin.lang", "en");
  await mount(h(LocaleProvider, null, h(AuthProvider, null, h(UpdateCheckRow))));
  await settle();
  await settle();
  return {
    sent: () =>
      fetch.requests.filter((r) => r.path === "/api/desktop/update/auto-check").map((r) => r.body),
  };
}

const control = () =>
  document.querySelector<HTMLButtonElement>(
    '[role="switch"][aria-label="Check for updates automatically"]',
  );
const isOn = () => control()?.getAttribute("aria-checked");

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("the automatic update check's switch", () => {
  it("shows the shell's state and tells it when turned off", async () => {
    const row = await open("on");
    await waitFor(() => control() !== null);
    expect(isOn()).toBe("true");
    await click(control()!);
    await waitFor(() => isOn() === "false");
    expect(row.sent()).toEqual([{ enabled: false }]);
  });

  it("goes back when the shell cannot be reached", async () => {
    await open("on", { refuse: true });
    await waitFor(() => control() !== null);
    await click(control()!);
    await settle();
    expect(isOn()).toBe("true");
  });

  it("is off and fixed while the environment holds it, and names what does", async () => {
    await open("off-by-env");
    await waitFor(() => control() !== null);
    expect(isOn()).toBe("false");
    expect(control()!.disabled).toBe(true);
    expect(document.body.textContent).toContain("PENGUIN_UPDATE_CHECK=off");
  });

  it("is absent in a browser, and where the shell has no switch to offer", async () => {
    await open("on", { me: ADMIN_ME });
    expect(control()).toBeNull();
    await unmountAll();
    await open(undefined);
    expect(control()).toBeNull();
  });
});
