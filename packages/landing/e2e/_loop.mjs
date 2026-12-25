// loop-shots.mjs <port> <out> <real|sample> : the RSI Loop section, finished, with the hero's end and the section below
import { chromium } from "@playwright/test";
import fs from "node:fs";
const [port, out, what, only = "", variant = ""] = process.argv.slice(2);
const query = [what === "sample" && "replay-sample", variant && `loop=${variant}`].filter(Boolean).join("&");
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const lang of ["zh", "en"]) for (const scheme of ["light", "dark"]) for (const width of [1440, 1024, 390]) {
  const name = `${lang}-${scheme}-${width}`;
  if (!new RegExp(only).test(name)) continue;
  const height = width === 390 ? 844 : 900;
  const ctx = await b.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: width === 390 ? 2 : 1 });
  await ctx.addInitScript(([l]) => localStorage.setItem("penguin-site.lang", l), [lang]);
  const p = await ctx.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(`http://localhost:${port}/?${query}`, { waitUntil: "domcontentloaded" });
  const s = p.locator("section", { has: p.locator("#rsi-loop") });
  await s.waitFor();
  const h = await s.evaluate((n) => n.getBoundingClientRect().height);
  await p.evaluate(() => document.querySelector("#rsi-loop").scrollIntoView());
  await p.waitForTimeout(5200);
  await p.screenshot({ path: `${out}/${variant && variant + "-"}${what}-${name}-screen.png` });
  await s.screenshot({ path: `${out}/${variant && variant + "-"}${what}-${name}.png` });
  if (width === 1440 || width === 390) {
    await p.evaluate(() => { const y = document.querySelector("#rsi-loop").getBoundingClientRect().top + scrollY; scrollTo(0, y - innerHeight * 0.62); });
    await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${variant && variant + "-"}${what}-${name}-above.png` });
    await p.evaluate(() => { const y = document.querySelector("#harness-os").getBoundingClientRect().top + scrollY; scrollTo(0, y - innerHeight * 0.62); });
    await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${variant && variant + "-"}${what}-${name}-below.png` });
  }
  const h2 = await s.evaluate((n) => n.getBoundingClientRect().height);
  console.log(name, "height", h, h2, "sideways", await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), errs.slice(0, 2).join("|"));
  await ctx.close();
}
await b.close();
