/**
 * The rules about a page's design (library/ui-rules/rules) over every surface of our own app, as
 * its picture shows it: the same program that looks at an Agent's page, look-design.mjs.
 *
 * design-rules.json holds what is there today, by surface, and only gets shorter: what isn't in it
 * fails here, with the element and what to do. An entry nothing matches any more is printed, to be
 * taken out. Now in it: Save buttons that lack the kit's `unchanged` until their forms move to it,
 * and the Benchmark page, whose source is another repository's. `DESIGN_RULES=write` writes the file anew; a reviewer reads what came in.
 */
import { test as base, expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { design } from "../../../plugins/agent-development/skills/penguin-plugin/scripts/look-design.mjs";
import { inPage } from "../../../plugins/agent-development/skills/penguin-plugin/scripts/look-in-page.mjs";
import { LAUNCH, holdStill, openSurface, pagesOf } from "../scripts/still-picture.mjs";
import { CAPTURE_CLOCK, SURFACES } from "../src/app/surfaces.ts";

const test = base.extend({
  open: [({ browser }, use) => use(pagesOf(browser, CAPTURE_CLOCK)), { scope: "worker" }],
});
test.use({ launchOptions: LAUNCH });
test.describe.configure({ timeout: 240_000 });

const list = new URL("design-rules.json", import.meta.url);
const known = JSON.parse(await readFile(list, "utf8"));
const writes = process.env.DESIGN_RULES === "write";

/** What the rules say about a page and the apps framed in it: by name, with the whole sentence. */
async function read(page) {
  const found = new Map();
  for (const frame of page.frames()) {
    const own = frame === page.mainFrame() ? null : await frame.frameElement();
    if (own && !(await own.isVisible())) continue;
    for (const { key, text, more } of await frame.evaluate(`(${inPage})(), (${design})()`))
      found.set(key, more > 0 ? `${text} The same for ${more} more.` : text);
  }
  return found;
}

for (const surface of SURFACES)
  test(`Design rules ${surface.id}`, async ({ open, baseURL }) => {
    const page = await open("desktop");
    await holdStill(page, CAPTURE_CLOCK.time);
    await openSurface(page, new URL("app.html", baseURL), surface, { mode: "light", lang: "zh" });
    const found = await read(page);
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
    for (const key of agreed.filter((one) => !found.has(one)))
      console.log(`${surface.id}: gone, take it out of design-rules.json: ${key}`);
    expect(
      [...found].filter(([key]) => !agreed.includes(key)).map(([, text]) => text),
      "Mend it, or say in the review why it stays and add it to e2e/design-rules.json",
    ).toEqual([]);
  });
