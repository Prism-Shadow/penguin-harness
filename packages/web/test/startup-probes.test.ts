// @vitest-environment jsdom
/**
 * Startup probes through the shell's real Project and badge stores, with HTTP stubbed.
 *
 * - Given a chat, the local Project and its Agents load first. Background reads wait for
 *   the Session list and the settling delay, and a window closed meanwhile cancels them.
 * - Given a stalled list, the fallback still starts local probes for a signed-in user.
 * - A hidden chat waits for a visible grace period even if the Session list is ready.
 * - Version information and explicit Models visits do not wait for badges. Signing out
 *   disarms a pending chat timer even on a route that would normally bypass the delay.
 */
import { act, createElement as h } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const projects = "/api/projects";
const agents = "/api/projects/p1/agents";

/** A fresh window for each scenario: the local-first signal and version caches live for a page. */
async function client() {
  vi.resetModules();
  const { ProjectProvider } = await import("../src/state/project");
  const { StartupProbeGate } = await import("../src/lib/startup-probes");
  const { noteLocalShown } = await import("../src/lib/local-first");
  const { useUpdateBadges } = await import("../src/lib/use-update-badges");

  function Badges() {
    useUpdateBadges(true, true);
    return h("textarea");
  }

  function shell(pathname: string, signedIn = true) {
    return h(StartupProbeGate, {
      pathname,
      signedIn,
      children: h(ProjectProvider, null, h(Badges)),
    });
  }

  vi.useFakeTimers();
  const fetch = stubFetch(({ path }) => {
    if (path === projects) {
      return json({ projects: [{ projectId: "p1", role: "owner", ownerUserId: "admin" }] });
    }
    if (path === agents) return json({ agents: [{ agentId: "default_agent", pluginUpdates: [] }] });
    return apiError(404, "not_found");
  });
  const paths = () => fetch.requests.map((r) => r.path);
  const probes = () =>
    paths().filter(
      (path) => path !== projects && path !== agents && !path.startsWith("/api/version"),
    );
  return { shell, paths, probes, noteLocalShown };
}

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

it("defers badge reads in a hidden window or during a brief reveal", async () => {
  const { shell, probes, noteLocalShown } = await client();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await mount(shell("/chat/new"));
  await act(noteLocalShown);
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const visibility = (value: boolean) => {
    hidden.mockReturnValue(value);
    document.dispatchEvent(new Event("visibilitychange"));
  };
  await advance(10000);
  visibility(false);
  await advance(1000);
  visibility(true);
  await advance(10000);
  expect(probes()).toEqual([]);
  visibility(false);
  await advance(1500);
  expect(probes().filter((p) => p === "/api/admin/plugin-modules")).toHaveLength(1);
});

it("loads the project before badges and cancels pending reads on leave", async () => {
  const { shell, paths, probes, noteLocalShown } = await client();
  const page = await mount(shell("/chat/new"));
  expect(page.container.querySelector("textarea")).not.toBeNull();
  await act(() => void vi.advanceTimersByTime(5000));
  await act(noteLocalShown);
  await act(() => void vi.advanceTimersByTime(1499));
  expect(paths()).toEqual(expect.arrayContaining([projects, agents]));
  expect(probes()).toEqual([]);
  await page.unmount();
  await act(() => void vi.advanceTimersByTime(10));
  expect(probes()).toEqual([]);
});

it("activates the background owner once after the local screen settles", async () => {
  const { shell, probes, paths: allPaths, noteLocalShown } = await client();
  const page = await mount(shell("/chat/session-1"));
  const editor = page.container.querySelector("textarea")!;
  editor.focus();
  editor.value = "unsent draft";
  editor.setSelectionRange(2, 6);
  await act(noteLocalShown);
  expect(probes()).toEqual([]);
  await act(async () => void (await vi.advanceTimersByTimeAsync(1500)));
  const paths = probes();
  expect(paths).toContain("/api/admin/plugin-modules");
  expect(paths).toContain("/api/projects/p1/models");
  expect(paths).toContain("/api/projects/p1/usage/errors");
  expect(allPaths()).toContain("/api/version/update-check");
  expect(allPaths().filter((p) => p === "/api/version")).toHaveLength(1);
  expect(document.activeElement).toBe(editor);
  expect(editor.value).toBe("unsent draft");
  expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 6]);
});

it("allows version and explicit Models reads during the delay", async () => {
  const { shell, probes, paths } = await client();
  const page = await mount(shell("/chat"));
  expect(paths()).toContain("/api/version");
  expect(probes()).toEqual([]);
  await page.rerender(shell("/models"));
  expect(probes()).toContain("/api/projects/p1/models");
});

it("still checks for local updates when the session list fails to settle", async () => {
  const { shell, probes } = await client();
  await mount(shell("/"));
  await act(() => void vi.advanceTimersByTime(5999));
  expect(probes()).toEqual([]);
  await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
  expect(probes()).toContain("/api/admin/plugin-modules");
});

it("cancels pending probes on sign-out and waits for sign-in on an explicit route", async () => {
  const { shell, probes, noteLocalShown } = await client();
  const page = await mount(shell("/chat"));
  await act(noteLocalShown);
  await page.rerender(shell("/models", false));
  await act(() => void vi.advanceTimersByTime(7000));
  expect(probes()).toEqual([]);
  await page.rerender(shell("/models"));
  expect(probes()).toContain("/api/projects/p1/models");
});
