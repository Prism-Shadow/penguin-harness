// @vitest-environment jsdom
/**
 * The sign-in of a group whose key the server fetches (Penguin Go, ModelScope), on a page that is
 * left and comes back.
 *
 * - Given the authorization is still starting as the page is left, when the page comes back, then the
 *   flow is the one that was started: the tab opened for it went to the provider, nothing was
 *   cancelled, and the dialog waits for the answer.
 * - Given the dialog is closed while it starts, the flow the server opened is cancelled and its tab
 *   closed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Activity, act, createElement as h } from "react";
import { en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import { KeyAuthDialog } from "@prismshadow/penguin-library-model/web/models/key-auth-dialog";
import {
  button,
  click,
  mount,
  settle,
  unmountAll,
} from "@prismshadow/penguin-web/test-helpers/dom";

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

const FLOW = { flowId: "flow-1", authorizeUrl: "https://provider.example/auth" };

async function startSlowly() {
  let answer!: (flow: typeof FLOW) => void;
  const endpoints = {
    start: vi.fn(() => new Promise<typeof FLOW>((resolve) => (answer = resolve))),
    status: vi.fn(() => Promise.resolve({ status: "pending" as const })),
    cancel: vi.fn(() => Promise.resolve()),
    retryApply: vi.fn(),
    flowNotFoundCode: "platform_auth_flow_not_found",
  };
  const tab = { opener: null, close: vi.fn(), location: { replace: vi.fn() } };
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  const at = (mode: "visible" | "hidden") =>
    h(Activity, {
      mode,
      children: h(KeyAuthDialog, {
        projectId: "p1",
        providerLabel: "Harbour",
        count: 1,
        endpoints: endpoints as never,
        texts: { intro: () => "Intro", appliedBody: () => "Applied", errors: {} as never },
        onClose: vi.fn(),
        onApplied: vi.fn(),
      }),
    });
  const { rerender } = await mount(at("visible"));
  await click(button(en.models.oauthAuthorize));
  expect(document.body.textContent).toContain(en.models.platformKeyStarting);
  return { endpoints, tab, at, rerender, answer: () => act(async () => answer(FLOW)) };
}

describe("the sign-in of a group whose key the server fetches", () => {
  it("goes on when its page is left during the start and comes back", async () => {
    const { endpoints, tab, at, rerender, answer } = await startSlowly();
    await rerender(at("hidden"));
    await answer();
    await settle();
    await rerender(at("visible"));
    await settle();

    expect(document.body.textContent).toContain(en.models.oauthWaiting);
    expect(tab.location.replace).toHaveBeenCalledWith(FLOW.authorizeUrl);
    expect(tab.close).not.toHaveBeenCalled();
    expect(endpoints.cancel).not.toHaveBeenCalled();
    expect(endpoints.status).toHaveBeenCalledWith("p1", FLOW.flowId);
  });

  it("is cancelled when it is taken down during the start", async () => {
    const { endpoints, tab, rerender, answer } = await startSlowly();
    await rerender(null);
    await answer();
    expect(endpoints.cancel).toHaveBeenCalledWith("p1", FLOW.flowId);
    expect(tab.close).toHaveBeenCalled();
  });
});
