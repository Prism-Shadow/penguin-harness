// @vitest-environment jsdom
/**
 * An error stays in its toast until it is closed, or until its cause is over (lib/standing-errors.ts).
 *
 * - Given a request that failed, when another request is answered, the error stays; when the same
 *   request is answered, it goes.
 * - Given a request that found no connection, any answer takes its error away.
 * - Given the same failure twice, there is one toast.
 * - Given an error no request made, it stays whatever is answered.
 */
import { act, createElement as h, Fragment } from "react";
import { Toaster } from "@prismshadow/penguin-kit";
import { toastError, toastStore } from "@prismshadow/penguin-ui";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFetch } from "../src/api/client";
import { AppToasts } from "../src/lib/app-toasts";
import { toastApiError } from "../src/lib/toast-api-error";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

/** What the server answers next for each path. */
let failing: Record<string, "refuses" | "away" | undefined>;

beforeEach(async () => {
  failing = {};
  toastStore.setState({ items: [] });
  stubFetch(async ({ path }) => {
    if (failing[path] === "away") throw new TypeError("Failed to fetch");
    return failing[path] === "refuses" ? apiError(500, "internal") : json({});
  });
  await mount(h(Fragment, null, h(AppToasts), h(Toaster)));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const ask = (path: string) => act(async () => void (await apiFetch(path).catch(toastApiError)));
const shown = () =>
  document.querySelectorAll('[data-slot="toast"]:not([data-ending-style])').length;

it("goes when the same request is answered, and not before", async () => {
  failing["/api/install"] = "refuses";
  await ask("/api/install");
  await ask("/api/install");
  expect(shown()).toBe(1);
  await ask("/api/me");
  expect(shown()).toBe(1);
  failing = {};
  await ask("/api/install");
  expect(shown()).toBe(0);
});

it("goes with any answer when there was no connection", async () => {
  failing["/api/install"] = "away";
  await ask("/api/install");
  expect(shown()).toBe(1);
  await ask("/api/me");
  expect(shown()).toBe(0);
});

it("stays when no request made it", async () => {
  await act(async () => void toastError("Pick a folder first"));
  await ask("/api/me");
  expect(shown()).toBe(1);
});
