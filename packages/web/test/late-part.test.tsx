// @vitest-environment jsdom
/** The place of a part whose code comes late (lib/late-part.tsx). */
import { afterEach, expect, it, vi } from "vitest";
import { LatePart } from "../src/lib/late-part";
import { S } from "../src/lib/strings";
import { ErrorBoundary } from "../src/rescue/error-boundary";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

it("says in its own place that the code didn't come, and leaves the page around it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Plot = () => {
    throw new TypeError("Failed to fetch dynamically imported module: /assets/a.js");
  };
  await mount(<div id="page">Cost <LatePart room="h-56"><Plot /></LatePart></div>); // prettier-ignore
  const page = document.querySelector("#page")!;
  expect(page.textContent).toContain("Cost");
  expect(page.querySelector("[data-unloaded]")?.textContent).toContain(S.latePart.failed);
  expect(page.querySelector("button")?.textContent).toBe(S.report.reload);
});

it("leaves a fault in the part itself to the page", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Broken = () => {
    throw new TypeError("no figures");
  };
  await mount(<ErrorBoundary fallback={String}><LatePart room="h-56"><Broken /></LatePart></ErrorBoundary>); // prettier-ignore
  expect(document.body.textContent).toContain("no figures");
});
