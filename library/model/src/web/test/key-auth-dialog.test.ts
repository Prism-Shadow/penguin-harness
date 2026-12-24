// @vitest-environment jsdom
/**
 * The sign-in of a group whose key the server fetches (Penguin Go, ModelScope), on a page that is
 * left and comes back.
 *
 * - Given the authorization is still starting as the page is left, when the page comes back, then the
 *   flow is the one that was started: the tab opened for it went to the provider, nothing was
 *   cancelled, and the dialog waits for the answer.
 * - Given it waits for the person, when the button is pressed again, then the same address opens and no
 *   second request is made.
 * - Given the server refuses to save a key again since it is saved, then the dialog reports it as saved.
 * - Given the key arrived and only its saving failed, then the button says Try again: it saves once more.
 * - Given the authorization is gone by then, then the button starts a new one.
 * - Given any refusal the server names, the dialog says it in our words, in both languages.
 * - Given the dialog is closed while it starts, the flow the server opened is cancelled and its tab
 *   closed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Activity, act, createElement as h, Fragment } from "react";
import { ApiError, en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import { KeyAuthDialog } from "../models/key-auth-dialog";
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
    await rerender(h(Fragment));
    await answer();
    expect(endpoints.cancel).toHaveBeenCalledWith("p1", FLOW.flowId);
    expect(tab.close).toHaveBeenCalled();
  });

  it("opens the same page again while it waits, with no second request", async () => {
    const { endpoints, answer } = await startSlowly();
    await answer();
    expect(document.body.textContent).toContain(en.models.oauthWaiting);
    await click(button(en.models.oauthAuthorize));
    expect(window.open).toHaveBeenLastCalledWith(
      FLOW.authorizeUrl,
      "_blank",
      "noopener,noreferrer",
    );
    expect(endpoints.start).toHaveBeenCalledTimes(1);
    expect(endpoints.cancel).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(en.models.oauthWaiting);
  });

  it("reports the key as saved when an earlier try got through and its answer was lost", async () => {
    const { endpoints, answer } = await startSlowly();
    endpoints.status.mockResolvedValueOnce({
      status: "apply_failed",
      error: "apply_failed",
    } as never);
    endpoints.retryApply.mockRejectedValue(new ApiError(409, "platform_auth_not_retryable", "Raw"));
    await answer();
    await settle();
    endpoints.status.mockResolvedValue({ status: "completed", applied: 1 } as never);
    await click(button(en.models.oauthSaveAgain));
    await settle();
    expect(document.body.textContent).toContain("Applied");
    expect(document.body.textContent).not.toContain("Raw");
    expect(endpoints.start).toHaveBeenCalledTimes(1);
  });

  it("starts anew when the authorization is gone as the key is saved again", async () => {
    const { endpoints, answer } = await startSlowly();
    endpoints.status.mockResolvedValueOnce({
      status: "apply_failed",
      error: "apply_failed",
    } as never);
    endpoints.retryApply.mockRejectedValue(
      new ApiError(404, "platform_auth_flow_not_found", "Raw"),
    );
    await answer();
    await settle();
    await click(button(en.models.oauthSaveAgain));
    await settle();
    expect(document.body.textContent).toContain(en.errors.byCode.platform_auth_flow_not_found);
    await click(button(en.models.oauthRetry));
    expect(endpoints.retryApply).toHaveBeenCalledTimes(1);
    expect(endpoints.start).toHaveBeenCalledTimes(2);
  });

  it.each([
    "platform_unreachable",
    "platform_start_failed",
    "modelscope_unreachable",
    "modelscope_rate_limited",
    "modelscope_start_failed",
  ] as const)("says %s in our words", async (code) => {
    const { endpoints, answer } = await startSlowly();
    await answer();
    await unmountAll();
    endpoints.start.mockRejectedValue(new ApiError(502, code, "Raw server words"));
    await mount(
      h(KeyAuthDialog, {
        projectId: "p1",
        providerLabel: "Harbour",
        count: 1,
        endpoints: endpoints as never,
        texts: { intro: () => "Intro", appliedBody: () => "Applied", errors: {} as never },
        onClose: vi.fn(),
        onApplied: vi.fn(),
      }),
    );
    await click(button(en.models.oauthAuthorize));
    await settle();
    expect(document.body.textContent).toContain(en.errors.byCode[code]);
    expect(document.body.textContent).not.toContain("Raw server words");
  });
});
