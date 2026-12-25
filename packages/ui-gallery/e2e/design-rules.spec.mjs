/**
 * The rules about a page's design (library/ui-rules/rules) over every surface of our own app, as
 * its picture shows it, in dark and in light, and the menus and dialogs that open from it: the same
 * program that looks at an Agent's page, look-design.mjs. A button that doesn't say it opens
 * something is not pressed: what the plugin page's 安装 leads to is not covered.
 *
 * design-rules.json holds what is there today, by surface, and only gets shorter: what isn't in it
 * fails here, with the element and what to do, and so does an entry nothing matches any more. A
 * surface that can't be judged says so and fails too, unless "not-judged" stands in its list, and so
 * does a button that opens nothing. Now in it: the Benchmark page, whose source is another
 * repository's. `DESIGN_RULES=write` writes the file anew; a reviewer reads what came in.
 */
import { test as base, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { design } from "../../../plugins/agent-development/skills/penguin-plugin/scripts/look-design.mjs";
import { inPage } from "../../../plugins/agent-development/skills/penguin-plugin/scripts/look-in-page.mjs";
import { LAUNCH, holdStill, openSurface, pagesOf, settled } from "../scripts/still-picture.mjs";
import { CAPTURE_CLOCK, SURFACES } from "../src/app/surfaces.ts";

const test = base.extend({
  open: [({ browser }, use) => use(pagesOf(browser, CAPTURE_CLOCK)), { scope: "worker" }],
});
test.use({ launchOptions: LAUNCH });
test.describe.configure({ timeout: 240_000 });

const list = new URL("design-rules.json", import.meta.url);
const known = JSON.parse(await readFile(list, "utf8"));
const writes = process.env.DESIGN_RULES === "write";

/**
 * What the rules say about a page and the apps framed in it: by name, with the whole sentence. With
 * it, how much each rule had before it and why a page can't be judged: silence alone proves nothing.
 */
async function read(page) {
  const found = new Map();
  const looked = [];
  const waits = [];
  for (const frame of page.frames()) {
    const own = frame === page.mainFrame() ? null : await frame.frameElement();
    if (own && !(await own.isVisible())) continue;
    const seen = await frame.evaluate(`(${inPage})(), (${design})()`);
    for (const { key, text, more } of seen.found)
      found.set(key, more > 0 ? `${text} The same for ${more} more.` : text);
    looked.push(seen.looked);
    if (!seen.waiting) continue;
    waits.push(seen.waiting);
    found.set("not-judged", `This page was not judged: ${seen.waiting}.`);
  }
  return { found, looked, waits };
}

/**
 * The buttons that open a menu or a dialog: which to press here, and which never. One that by its
 * name also sends, deletes, starts, stops, installs or updates something is never pressed, so that
 * no copy of this does so on somebody's real data. Of those that are alike one is enough: the
 * sidebar's on one page, a conversation's on one, one row's menu, one "?".
 */
const openers = (page, surface) =>
  page.evaluate(
    ({ sidebar, inside }) => {
      const ACTS =
        /发送|删除|移除|清空|安装|卸载|运行|启动|重启|开始|停止|更新|升级|发布|归档|\b(send|delete|remove|clear|install|uninstall|run|start|restart|stop|update|upgrade|publish|archive)\b/i;
      const { shown, words } = window.__look.tools;
      const kinds = new Set();
      const press = [];
      const never = [];
      for (const el of document.querySelectorAll("button[aria-haspopup]:not(:disabled)")) {
        if (!shown(el) || el.getAttribute("aria-haspopup") === "false") continue;
        const name = words(el) || "(no name)";
        if (ACTS.test(name)) {
          never.push(name);
          continue;
        }
        const kind = /^说明：|更多操作|员工操作/.exec(name)?.[0] ?? name;
        const frame = el.closest("[data-slot=sidebar]") || name === "搜索";
        if (!(frame ? sidebar : inside) || kinds.has(kind)) continue;
        kinds.add(kind);
        el.dataset.toPress = String(press.length);
        press.push(name);
      }
      return { press, never };
    },
    {
      sidebar: surface.id === "chat-new",
      inside: !/^chat-(?!new$)|^desktop-window$/.test(surface.id),
    },
  );

/** What lies open over the page: menus, popups and dialogs. The outermost of each, by its id. */
const layers = (page) =>
  page.evaluate(() => {
    const OPEN =
      "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-slot$=-content][data-open]";
    const { shown } = window.__look.tools;
    return [...document.querySelectorAll(OPEN)]
      .filter((el) => shown(el) && !el.parentElement.closest(OPEN))
      .map((el, n) => (el.id ||= `opened-${Date.now()}-${n}`));
  });

/** How long a press may take to open or close something: only a fault, or a busy machine, needs it. */
const PRESS_MS = 10_000;

/** Presses each once, judges what opens, and closes it again. */
async function judgeOpened(page, surface, found) {
  const { press, never } = await openers(page, surface);
  const judged = [];
  const untouched = never.map((name) => `${name} (never pressed)`);
  /** What could not be judged fails the surface: a menu that no longer opens is no silent one. */
  const not = [];
  const failed = (name, why) => {
    not.push(`${name} (${why})`);
    found.set(`opened “${name}”: not-judged`, `What “${name}” opens was not judged: ${why}.`);
  };
  const before = await layers(page);
  const opened = async () => (await layers(page)).filter((id) => !before.includes(id));
  /** Waits until something is open, or until nothing is any more. */
  const comes = (some) =>
    expect
      .poll(async () => (await opened()).length > 0, { timeout: PRESS_MS })
      .toBe(some)
      .then(() => true)
      .catch(() => false);
  for (const [n, name] of press.entries()) {
    try {
      await page.locator(`[data-to-press="${n}"]`).click({ timeout: PRESS_MS });
      if (!(await comes(true))) throw new Error("nothing opened");
      await settled(page, { quiet: 500, patience: 10_000 });
      const [id] = (await opened()).slice(-1);
      if (!id) throw new Error("it closed by itself");
      const seen = await page.evaluate(`(${design})(${JSON.stringify(id)})`);
      if (seen.waiting) throw new Error(seen.waiting);
      judged.push(`${name}: ${seen.found.length || "nothing"} found, ${seen.looked}`);
      for (const { key, text } of seen.found) found.set(`opened “${name}”: ${key}`, text);
    } catch (e) {
      failed(name, e.message.split("\n")[0].slice(0, 100));
    }
    await page.keyboard.press("Escape");
    if (await comes(false)) continue;
    for (const left of press.slice(n + 1)) failed(left, `“${name}” stayed open before it`);
    break;
  }
  if (judged.length) console.log(`${surface.id}, opened:\n  ${judged.join("\n  ")}`);
  if (untouched.length + not.length > 0)
    console.log(`${surface.id}, NOT JUDGED when opened: ${[...untouched, ...not].join(" | ")}`);
}

/** Everything found on a surface: in dark, in light, and in what opens from it in light. */
async function judge(page, baseURL, surface, planted = "") {
  await holdStill(page, CAPTURE_CLOCK.time);
  // It follows the system, so the app itself goes over, charts and pictures included.
  await page.emulateMedia({ colorScheme: "dark" });
  await openSurface(page, new URL("app.html", baseURL), surface, { mode: "system", lang: "zh" });
  if (planted) {
    await page.addStyleTag({ content: planted });
    // A shadow fades in on the kit's parts: read at once, it isn't there yet.
    await settled(page);
  }
  const found = new Map();
  for (const scheme of ["dark", "light"]) {
    const begun = Date.now();
    if (scheme === "light") {
      await page.emulateMedia({ colorScheme: "light" });
      await page.waitForFunction(() => !document.documentElement.classList.contains("dark"));
      await settled(page);
    }
    const seen = await read(page);
    for (const [key, text] of seen.found) {
      // What both show is one fault, not two.
      found.delete(`dark: ${key}`);
      found.set(scheme === "dark" ? `dark: ${key}` : key, text);
    }
    console.log(
      `${surface.id}, ${scheme}, ${Date.now() - begun} ms: ${seen.waits.length ? `NOT JUDGED, ${seen.waits.join("; ")}` : `${seen.found.size || "nothing"} found in this state: ${seen.looked.join("; ")}`}`,
    );
  }
  const begun = Date.now();
  await judgeOpened(page, surface, found);
  console.log(`${surface.id}, what opens took ${Date.now() - begun} ms`);
  return found;
}

test("a fault that only dark has, or only an open menu, is found", async ({ open, baseURL }) => {
  const page = await open("desktop");
  const surface = SURFACES.find(({ id }) => id === "machines");
  const raised = "box-shadow: 0 0 0 1px #888, 0 2px 4px #0008 !important";
  const found = await judge(
    page,
    baseURL,
    surface,
    `html.dark [data-machine] { ${raised} }
     [data-slot=dropdown-menu-content] [role=menuitem] { min-width: 160px; min-height: 60px; ${raised} }`,
  );
  await page.close();
  const rules = [...found.keys()].map((key) => key.replace(/ <.*/, ""));
  expect(rules).toContain("dark: edge-and-shadow");
  expect(rules).not.toContain("edge-and-shadow");
  expect(rules.filter((key) => /^opened .*: edge-and-shadow$/.test(key))).not.toEqual([]);
});

for (const surface of SURFACES)
  test(`Design rules ${surface.id}`, async ({ open, baseURL }) => {
    const page = await open("desktop");
    const found = await judge(page, baseURL, surface);
    await page.close();
    if (writes) {
      const all = JSON.parse(await readFile(list, "utf8"));
      delete all[surface.id];
      if (found.size > 0) all[surface.id] = [...found.keys()].sort();
      const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1)));
      await writeFile(list, `${JSON.stringify(sorted, null, 2)}\n`);
      for (const [key, text] of found) console.log(`${surface.id} [${key.split(" ")[0]}] ${text}`);
      return;
    }
    const agreed = known[surface.id] ?? [];
    expect(
      agreed.filter((one) => !found.has(one)),
      "Mended, or no longer seen: take it out of e2e/design-rules.json",
    ).toEqual([]);
    expect(
      [...found].filter(([key]) => !agreed.includes(key)).map(([, text]) => text),
      "Mend it, or say in the review why it stays and add it to e2e/design-rules.json",
    ).toEqual([]);
  });
