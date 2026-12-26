/**
 * The suites read Kubai, Lucide, Base UI and the calendar from bundles (package-bundles.mjs).
 *
 * - Given a package of another version, or patched, then its bundle is another one.
 * - Given a package's entries, then its bundle has each of them.
 * - Given a suite that mocks one of the packages, then its own import and the kit's get the mock.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Separator, Spinner } from "@prismshadow/penguin-kit";
import { Loader2Icon } from "lucide-react";
import { bundlesKey, packageBundles } from "./package-bundles.mjs";

vi.mock("lucide-react", async (original) => ({
  ...(await original<typeof import("lucide-react")>()),
  Loader2Icon: () => "a mocked icon",
}));
vi.mock("../../kit/node_modules/@base-ui/react/separator/index.mjs", () => ({
  Separator: () => "a mocked separator",
}));

it("another version or patch of a package has another bundle", () => {
  const dir = (version: string) => `/.pnpm/lucide-react@${version}/node_modules/lucide-react`;
  const key = (version: string) => bundlesKey([{ dir: dir(version), entries: [] }], "0.27.0");
  expect(key("1.92.0")).toBe(key("1.92.0"));
  expect(new Set([key("1.92.0"), key("1.92.1"), key("1.92.0_patch_hash=a1")]).size).toBe(3);
});

it("a bundle has every module that others import from the package", () => {
  for (const { dir, bundle, entries } of packageBundles()) {
    expect(dir).toContain(`${path.sep}.pnpm${path.sep}`);
    expect(entries.filter((entry) => !existsSync(path.join(bundle, entry)))).toEqual([]);
  }
});

it("a mocked package stays mocked, for the suite and for the kit", () => {
  expect(renderToStaticMarkup(createElement(Loader2Icon))).toBe("a mocked icon");
  expect(renderToStaticMarkup(createElement(Spinner))).toBe("a mocked icon");
  expect(renderToStaticMarkup(createElement(Separator))).toBe("a mocked separator");
});
