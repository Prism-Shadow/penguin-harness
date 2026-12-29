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
} from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  click,
  mount,
  switchNamed,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const checked = () => switchNamed("Company mode").getAttribute("aria-checked");

async function open() {
  const server = adminSettingsServer({ ...STORED_SETTINGS, companyMode: false });
  await mount(
    h(ServerSwitchCard, {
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
  const server = await open();
  server.refuseNext(500, "internal");
  await click(switchNamed("Company mode"));
  await waitFor(() => document.querySelector('[role="alert"]') !== null);
  expect(checked()).toBe("false");
  await click(switchNamed("Company mode"));
  expect(server.puts().at(-1)).toEqual({ companyMode: true });
  expect(checked()).toBe("true");
  expect(document.querySelector('[role="alert"]')).toBeNull();
});
