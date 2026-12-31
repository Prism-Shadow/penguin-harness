// @vitest-environment jsdom
/**
 * The sites' GitHub link (src/components/site/site-controls.tsx).
 *
 * - Given GitHub's answer, it shows the number of stars and says it in its name.
 * - Given no number, because GitHub refuses or cannot be reached, it is the mark alone.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SiteGitHubLink } from "../src/components/site/site-controls";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const link = () => document.querySelector("a")!;
const show = async (answer: () => Promise<Response>) => {
  vi.stubGlobal("fetch", vi.fn(answer));
  await mount(
    createElement(SiteGitHubLink, {
      href: "https://example.test/repo",
      apiUrl: "https://example.test/api",
      label: "GitHub",
    }),
  );
};

describe("the GitHub link", () => {
  it("shows the number of stars", async () => {
    await show(() => Promise.resolve(Response.json({ stargazers_count: 4176 })));
    await vi.waitFor(() => expect(link().textContent).toBe("4,176"));
    expect(link().getAttribute("aria-label")).toBe("GitHub, 4,176 stars");
  });

  it.each([
    ["GitHub refuses", () => Promise.resolve(new Response("{}", { status: 403 }))],
    ["GitHub cannot be reached", () => Promise.reject(new TypeError("offline"))],
  ])("is the mark alone when %s", async (_case, answer) => {
    await show(answer);
    await vi.waitFor(() => expect(link().hasAttribute("data-pending")).toBe(false));
    expect(link().textContent).toBe("");
    expect(link().getAttribute("aria-label")).toBe("GitHub");
  });
});
