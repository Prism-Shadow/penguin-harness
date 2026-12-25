// @vitest-environment jsdom
/**
 * The stylesheets of a workbench page made of the component kit.
 *
 * - Given such a page as the server sends it, with the kit's stylesheet and the page's own classes,
 *   when the app gives its frame a look, then those two stay its only stylesheets: the sheet for
 *   pages in plain HTML would restyle the kit's buttons and fields, as its rules lie in no layer.
 * - Given a page in plain HTML, then it gets that sheet.
 */
import { expect, it } from "vitest";
import { withUiRuntime } from "../../../library/workbench/src/page-html";
import {
  applyWorkbenchTheme,
  WORKBENCH_THEME_HREF,
  type WorkbenchTheme,
} from "../src/lib/workbench-theme";

const HTML = "<!doctype html><html><head><title>Slides</title></head><body></body></html>";
const LOOK: WorkbenchTheme = {
  dark: false,
  fontSize: "16px",
  attrs: {},
  vars: { "--ui-fg": "#222222" },
  fontFaces: "",
};

function sheetsOf(html: string): (string | null)[] {
  const page = new DOMParser().parseFromString(html, "text/html");
  applyWorkbenchTheme(page, LOOK);
  return [...page.querySelectorAll('link[rel="stylesheet"]')].map((el) => el.getAttribute("href"));
}

it("leaves a page made of the kit with the kit's stylesheet and its own classes", () => {
  const served = withUiRuntime(HTML, 0, {
    imports: { "@prismshadow/penguin-kit": "penguin-kit.js" },
    stylesheets: ["penguin-kit.css"],
    preload: [],
    classes: "classes.css",
  });
  expect(sheetsOf(served)).toEqual(["../sdk/ui/penguin-kit.css", "classes.css"]);
});

it("gives a page in plain HTML the sheet for such pages", () => {
  expect(sheetsOf(HTML)).toEqual([WORKBENCH_THEME_HREF]);
});
