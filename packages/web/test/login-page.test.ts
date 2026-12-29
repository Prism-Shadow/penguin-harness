// @vitest-environment jsdom
/**
 * The login page's ways back in: the admin's own command, and for every other account the admin.
 */
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { S } from "../src/lib/strings";
import { LoginPage } from "../src/pages/login";
import { AuthProvider } from "../src/state/auth";
import { LocaleProvider } from "../src/state/locale";
import { ThemeProvider } from "../src/state/theme";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, stubFetch } from "./helpers/fetch";

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

it("says how each account gets back in", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  stubFetch(async () => apiError(401, "unauthorized"));
  await mount(
    h(
      MemoryRouter,
      null,
      h(LocaleProvider, null, h(ThemeProvider, null, h(AuthProvider, null, h(LoginPage)))),
    ),
  );
  const said = document.body.textContent!;
  expect(said).toContain("penguin server reset-admin-password");
  expect(said).toContain(S.auth.forgotOtherAccounts);
});
