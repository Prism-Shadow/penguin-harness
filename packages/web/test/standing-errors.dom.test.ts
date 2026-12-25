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
import { act, createElement as h } from "react";
import { toast, Toaster } from "@prismshadow/penguin-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFetch } from "../src/api/client";
import { toastApiError } from "../src/lib/toast-api-error";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

/** What the server answers next for each path. */
let failing: Record<string, "refuses" | "away" | undefined>;

beforeEach(async () => {
  failing = {};
  stubFetch(async ({ path }) => {
    if (failing[path] === "away") throw new TypeError("Failed to fetch");
    return failing[path] === "refuses" ? apiError(500, "internal") : json({});
  });
  await mount(h(Toaster));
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
  await act(async () => void toast.error("Pick a folder first"));
  await ask("/api/me");
  expect(shown()).toBe(1);
});
