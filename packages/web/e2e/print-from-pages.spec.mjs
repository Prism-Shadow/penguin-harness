/**
 * An app's page prints with `window.print()`, against the real server, in a dark app. No print
 * window opens here: the copy the app prints (lib/frame-print.ts) says what it holds instead.
 *
 * - The copy holds what is typed, chosen and drawn, and every row of a list that scrolls.
 * - It is light, runs no script, and nothing is left of it.
 * - A second call while the first is under way prints nothing more; a later one prints again.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { zip } from "./workbench-zip.mjs";

const BASE = process.env.BASE_URL;

const PAGE = `<!doctype html><html><head><title>Quote 7</title><style>
  html, body { height: 100%; margin: 0 }
  .app { height: 100vh; display: flex; flex-direction: column; overflow: hidden }
  .list { flex: 1; min-height: 0; overflow: auto }
</style></head><body><div class="app"><header>
  <input id="to"><select id="tax"><option>6%<option>13%</select><input type="checkbox" id="paid">
  <textarea id="note"></textarea><canvas id="chart" width="80" height="40"></canvas>
  <img id="logo" src="logo.svg">
  <button onclick="document.body.dataset.paper = 'yes'; print(); delete document.body.dataset.paper">Print</button>
</header><div class="list"></div></div><script>
  parent.pageRuns = (parent.pageRuns ?? 0) + 1;
  document.querySelector(".list").innerHTML = Array.from({ length: 90 }, (_, i) => "<p>Row " + (i + 1) + "</p>").join("");
  const pen = chart.getContext("2d");
  pen.fillStyle = "rgb(200, 0, 0)";
  pen.fillRect(0, 0, 80, 40);
</script></body></html>`;

const INDEX = `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: { Workbench: { create() { return { api: { main: { async handle() { return { body: null }; } } } }; } } },
} satisfies WorkbenchPackage;
`;

test("an app's page prints as it stands, and light, in a dark app", async ({ page }) => {
  await provisionAndLogin(page.request, "print_dark", "print-from-pages-1");
  await setAccountPrefs(page.request, { lang: "en" });
  await page.emulateMedia({ colorScheme: "dark" });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const tab = {
    id: "quotes.main",
    key: "main",
    title: "Quotes",
    renderer: { iframe: { src: "ui/index.html" } },
  };
  const workbench = {
    name: "Workbench",
    requires: { host: { iface: "penguin#WorkbenchHost", from: "Host" } },
    provides: { main: "penguin#WorkbenchMain" },
    contributes: { "WebModule.sessionTabs": [tab] },
  };
  const manifest = {
    name: "quotes",
    version: "1.0.0",
    type: "module",
    penguin: { modules: [workbench] },
  };
  const archive = zip({
    "quotes/package.json": JSON.stringify(manifest),
    "quotes/index.ts": INDEX,
    "quotes/ui/index.html": PAGE,
    "quotes/ui/logo.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"/>`,
  });
  const imported = await page.request.post(
    `${BASE}/api/projects/${projects[0].projectId}/agents/default_agent/workbenches/archive`,
    { data: { overwrite: true, dataBase64: archive.toString("base64") } },
  );
  expect(imported.ok(), await imported.text()).toBeTruthy();

  await page.addInitScript(() => {
    if (top !== self) return;
    window.prints = [];
    const told = (view) => () => {
      const doc = view.document;
      const list = doc.querySelector(".list");
      window.prints.push({
        title: doc.title,
        to: doc.querySelector("#to").value,
        tax: doc.querySelector("#tax").value,
        paid: doc.querySelector("#paid").checked,
        note: doc.querySelector("#note").value,
        paper: doc.body.dataset.paper,
        drawn: doc.querySelector("img#chart")?.naturalWidth,
        logo: doc.querySelector("#logo").naturalWidth,
        hiddenRows: list.scrollHeight - list.clientHeight,
        dark: doc.documentElement.matches(".dark"),
        ink: view.getComputedStyle(doc.body).color,
      });
    };
    // Before the app's own listener on the frame.
    const onLoad = ({ target }) => {
      if (target.nodeName === "IFRAME" && target.sandbox.contains("allow-modals"))
        target.contentWindow.print = told(target.contentWindow);
    };
    document.addEventListener("load", onLoad, true);
  });
  await page.goto(`${BASE}/apps`);
  await page.getByRole("button", { name: /^Quotes,/ }).click();
  const quotes = page.getByRole("region", { name: "Quotes" }).frameLocator("iframe");
  await quotes.locator("#to").fill("Li Wei");
  await quotes.locator("#tax").selectOption("13%");
  await quotes.locator("#paid").check();
  await quotes.locator("#note").fill("Two lines\nof a note");
  const button = quotes.getByRole("button", { name: "Print" });
  await expect(page.locator("html.dark")).toHaveCount(1);
  const frames = await page.locator("iframe").count();
  await button.evaluate((el) => {
    el.click();
    el.click();
  });
  await expect.poll(() => page.evaluate(() => window.prints.length)).toBe(1);
  await expect(page.locator("iframe")).toHaveCount(frames);
  await expect(page.locator("html.dark")).toHaveCount(1);
  const [copy] = await page.evaluate(() => window.prints);
  expect(copy).toMatchObject({
    title: "Quote 7",
    to: "Li Wei",
    tax: "13%",
    paid: true,
    note: "Two lines\nof a note",
    paper: "yes",
    drawn: 80,
    logo: 60,
    hiddenRows: 0,
    dark: false,
  });
  const ink = copy.ink.match(/[\d.]+/g).map(Number);
  expect(copy.ink.startsWith("rgb") ? ink[0] / 255 : ink[0]).toBeLessThan(0.5);
  expect(await page.evaluate(() => window.pageRuns)).toBe(1);

  await button.click();
  await expect.poll(() => page.evaluate(() => window.prints.length)).toBe(2);
});
