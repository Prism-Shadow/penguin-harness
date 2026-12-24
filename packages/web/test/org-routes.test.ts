// @vitest-environment jsdom
/**
 * Given a saved link to an unknown organization subroute, opening it renders that
 * organization's overview and replaces the bad address instead of growing it.
 */
import { createElement as h } from "react";
import { afterEach, expect, it } from "vitest";
import { BETA_NOTICE_KEY } from "@prismshadow/penguin-library-organization/web/company/company-beta";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { OrgRoutes } from "@prismshadow/penguin-library-organization/web/company/org-routes";
import { S } from "../src/lib/strings";
import { ThemeProvider } from "../src/state/theme";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mountAgentApp, whereIs } from "./helpers/agent-app";
import { run, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("replaces an unknown nested organization address with its overview", async () => {
  localStorage.setItem(BETA_NOTICE_KEY, "1");
  stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === "/api/projects") return json({ projects: [{ projectId: "proj", role: "owner" }] });
    if (path === "/api/projects/proj/agents") return json({ agents: [] });
    if (path === "/api/projects/proj/organizations") {
      return json({ organizations: [{ projectId: "proj", orgId: "acme", name: "Acme" }] });
    }
    return apiError(404, "not_found");
  });

  const at = "/org/proj/acme/channel/missing";
  const router = await mountAgentApp(
    h(ThemeProvider, null, h(CompanyProvider, null, h(OrgRoutes))),
    {
      route: "/org/*",
      at,
      // Stop the old relative redirect on its first wrong address rather than letting it loop.
      extra: [{ path: `${at}/overview`, element: h("p", null, "Wrong address") }],
    },
  );

  expect(whereIs(router)).toBe("/org/proj/acme/overview");
  await waitFor(() => document.querySelector("h1")?.textContent === S.nav.org.overview);
  await run(() => router.navigate(-1));
  expect(whereIs(router)).toBe("/chat");
});
