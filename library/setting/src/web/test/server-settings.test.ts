// @vitest-environment jsdom
/**
 * Settings › Server when the server's settings can't be read (server-settings.tsx).
 *
 * - The page asks once for all its cards, and says once why it has none: no toast, no switch with a
 *   guessed value. What doesn't need the settings is there.
 * - Retry asks again; the answer brings the cards, with what the server stored, and isn't asked for
 *   a second time.
 */
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { createElement as h } from "react";
import {
  AuthProvider,
  LocaleProvider,
  setActiveStrings,
  zh,
  en,
} from "@prismshadow/penguin-web/internal";
import { ADMIN_ME, STORED_SETTINGS } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  settle,
  switchNamed,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { ServerPage } from "../pages/server/page";

const SETTINGS = "/api/admin/settings";

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("says once that they can't be read, and Retry brings the cards", async () => {
  let down = true;
  const server = stubFetch((request) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === `${SETTINGS}/proxy-probe`) return json({ targets: [] });
    if (request.path !== SETTINGS) return apiError(404, "not_found");
    return down
      ? apiError(500, "internal")
      : json({ settings: { ...STORED_SETTINGS, agentApiEnabled: false } });
  });
  const asked = () => server.requests.filter((r) => r.path === SETTINGS).length;
  const toasts = hearToasts();
  const said = () => document.querySelectorAll("[data-read-failed]").length;
  await mount(h(LocaleProvider, null, h(AuthProvider, null, h(ServerPage))));
  await waitFor(() => said() === 1);
  await settle();
  expect(asked()).toBe(1);
  expect(toasts).toEqual([]);
  expect(document.body.textContent).toContain(en.readFailed.serverSettings);
  expect(document.querySelector('[role="switch"], [data-settings-anchor="proxy"]')).toBeNull();
  expect(document.querySelector('[data-settings-anchor="version-engine"]')).not.toBeNull();

  down = false;
  await click(button(en.common.retry));
  await waitFor(() => said() === 0);
  await settle();
  expect(asked()).toBe(2);
  expect(switchNamed(en.settings.agentApiToggle).getAttribute("aria-checked")).toBe("false");
  expect(switchNamed(en.settings.agentApiToggle).getAttribute("aria-disabled")).not.toBe("true");
});
