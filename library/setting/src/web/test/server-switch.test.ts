// @vitest-environment jsdom
/**
 * A switch over the whole server (server-switch.tsx), against the admin settings fake: it shows
 * what the server stored, not what was asked for, and a refused write puts it back and says why.
 * That it asks before it goes off is packages/web/test/confirm-first.test.ts's.
 */
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { createElement as h } from "react";
import { ShieldIcon } from "kubai-icons-react/line";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { ServerSwitchCard } from "../server-switch";
import {
  STORED_SETTINGS,
  adminSettingsServer,
  readSettings,
} from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  switchNamed,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const checked = () => switchNamed("Company mode").getAttribute("aria-checked");

async function open(companyMode: boolean) {
  const server = adminSettingsServer({ ...STORED_SETTINGS, companyMode });
  await mount(
    h(ServerSwitchCard, {
      read: readSettings,
      setting: "companyMode",
      title: "Company",
      failed: "Company mode",
      off: { title: "Turn off?", body: "Everyone loses it.", confirm: "Turn off" },
      row: { anchor: "company", icon: ShieldIcon, label: "Company mode", description: "For all." },
    }),
  );
  await waitFor(() => !switchNamed("Company mode").hasAttribute("data-disabled"));
  return server;
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("goes back to the stored value when the write is refused, and says why", async () => {
  const server = await open(false);
  server.refuseNext(500, "internal");
  await click(switchNamed("Company mode"));
  await waitFor(() => document.querySelector('[role="alert"]') !== null);
  expect(checked()).toBe("false");
  await click(switchNamed("Company mode"));
  expect(server.puts().at(-1)).toEqual({ companyMode: true });
  expect(checked()).toBe("true");
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

it("stays on when turning it off is refused, and says why", async () => {
  const server = await open(true);
  server.refuseNext(500, "internal");
  await click(switchNamed("Company mode"));
  await click(button("Turn off"));
  await waitFor(() => document.querySelector('[role="alert"]') !== null);
  expect(server.puts()).toEqual([{ companyMode: false }]);
  expect(checked()).toBe("true");
  expect(server.stored().companyMode).toBe(true);
});
