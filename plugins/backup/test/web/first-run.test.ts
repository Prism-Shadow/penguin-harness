// @vitest-environment jsdom
/**
 * The desktop app's first-run notice (plugins/backup/src/web/restore-layer.tsx), with the shell's
 * shell-step bridge on the window and the fetch fake for the server.
 *
 * - Given an install that holds no conversation and a notice no admin dismissed, the window offers
 *   the restore; dismissing it tells the server, which keeps it for every window.
 * - Given a dismissal the server already keeps, or an install that holds conversations, nothing is
 *   offered.
 * - Given a person who is not an admin (the status read is refused), nothing is offered.
 * - Given a browser, which has no shell bridge, the layer draws nothing and asks nothing.
 */
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import type { BackupStatus } from "../../src/types";
import type { ShellStepBridge } from "../../src/web/restore-bridge";
import { RestoreLayer } from "../../src/web/restore-layer";
import { S } from "../../src/web/strings";
import {
  button,
  click,
  hasButton,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const STATUS: BackupStatus = {
  job: null,
  folder: "/home/ana/Documents",
  fresh: true,
  firstRunDismissed: false,
};

const shell: ShellStepBridge = {
  chooseFile: async () => null,
  chooseFolder: async () => null,
  run: () => undefined,
  state: async () => ({ phase: "idle" }),
  reset: () => undefined,
  onUpdate: () => () => undefined,
};

function serve(status: BackupStatus | "forbidden") {
  return stubFetch((r) => {
    if (r.path === "/api/admin/backup" && status === "forbidden")
      return apiError(403, "admin_required");
    if (r.path === "/api/admin/backup") return json(status);
    if (r.path === "/api/admin/backup/first-run/dismiss")
      return json({ ...(status as BackupStatus), firstRunDismissed: true });
    return apiError(404, "not_found");
  });
}

async function open(): Promise<void> {
  await mount(h(LocaleProvider, null, h(RestoreLayer)));
}

/** Lets the status read settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

describe("the desktop app's first-run notice", () => {
  it("offers the restore on a fresh install, and the server keeps its dismissal", async () => {
    vi.stubGlobal("penguinWindow", { shellStep: shell });
    const fetch = serve(STATUS);
    await open();
    await waitFor(() => hasButton(S.backup.wizard.firstRunAction));
    await click(button(S.backup.wizard.notNow));
    expect(hasButton(S.backup.wizard.firstRunAction)).toBe(false);
    await waitFor(() =>
      fetch.requests.some(
        (r) => r.path === "/api/admin/backup/first-run/dismiss" && r.method === "POST",
      ),
    );
  });

  it.each([
    ["the server keeps a dismissal", { ...STATUS, firstRunDismissed: true }],
    ["the install holds conversations", { ...STATUS, fresh: false }],
    ["the person is not an admin", "forbidden" as const],
  ])("offers nothing when %s", async (_why, status) => {
    vi.stubGlobal("penguinWindow", { shellStep: shell });
    serve(status);
    await open();
    await settled();
    expect(hasButton(S.backup.wizard.firstRunAction)).toBe(false);
  });

  it("draws nothing and asks nothing in a browser", async () => {
    const fetch = serve(STATUS);
    await open();
    await settled();
    expect(hasButton(S.backup.wizard.firstRunAction)).toBe(false);
    expect(fetch.requests).toEqual([]);
  });
});
