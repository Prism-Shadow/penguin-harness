# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: live-playback.spec.mjs >> waits for explicit playback with reduced motion
- Location: e2e/live-playback.spec.mjs:403:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('iframe[src*="fresh=1"]').contentFrame().locator('[data-slot="composer"] textarea')
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 15000ms
  - waiting for locator('iframe[src*="fresh=1"]').contentFrame().locator('[data-slot="composer"] textarea')

```

```yaml
- text: "[plugin:vite:import-analysis] Failed to resolve import \"./ifaces.json\" from \"../web/src/web-root.ts\". Does the file exist? /home/zhengyw/penguin-wt/landing-rsi-loop/packages/web/src/web-root.ts:29:18 53 | moduleDefOf 54 | } from \"@prismshadow/penguin-core/kernel\"; 55 | import table from \"./ifaces.json\"; | ^ 56 | import { pluginWebModules } from \"./plugin-web.gen\"; 57 | import { WebAppModule } from \"./web-app/module\"; at TransformPluginContext._formatLog (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:29250:43) at TransformPluginContext.error (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:29247:14) at normalizeUrl (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:27370:18) at process.processTicksAndRejections (node:internal/process/task_queues:104:5) at async file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:27428:32 at async Promise.all (index 2) at async TransformPluginContext.transform (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:27396:4) at async EnvironmentPluginContainer.transform (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:29048:14) at async loadAndTransform (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:22914:26) at async viteTransformMiddleware (file:///home/zhengyw/penguin-wt/landing-rsi-loop/node_modules/.pnpm/vite@7.3.7_@types+node@24.13.3_jiti@2.7.0_lightningcss@1.32.0_tsx@4.22.4_yaml@2.9.0/node_modules/vite/dist/node/chunks/config.js:24790:20) Click outside, press Esc key, or fix the code to dismiss. You can also disable this overlay by setting"
- code: server.hmr.overlay
- text: to
- code: "false"
- text: in
- code: vite.config.ts
- text: .
```

# Test source

```ts
  1   | /**
  2   |  * The homepage plays a single evolution round when its frame comes into view: the request is
  3   |  * sent, then the default Agent's Self-Evolution Workbench (the pinned package's page, in a frame
  4   |  * of its own inside the app) opens the round's Benchmark, and the conversation ends beside its
  5   |  * score curve. Stopping restores a new chat, and reduced motion waits for Play. Setup prompts
  6   |  * stay out of the walkthrough. The AMSP player has independent pause and resume controls.
  7   |  */
  8   | import { test, expect } from "@playwright/test";
  9   | 
  10  | const composer = '[data-slot="composer"] textarea';
  11  | /** The workbench's page frame inside the app, wherever it is shown. */
  12  | const WORKBENCH = 'iframe[src*="/workbenches/benchmark/ui/"]';
  13  | /** The workbench's page shown under `root` (the app's frame, or one of its panes). */
  14  | const workbenchPage = (root) => root.locator(`${WORKBENCH}:visible`).first().contentFrame();
  15  | 
  16  | async function openHero(page, lang = "zh", useVirtualClock = true) {
  17  |   await page.addInitScript((lang) => {
  18  |     localStorage.setItem("penguin-site.lang", lang);
  19  |     localStorage.setItem("penguin-site.theme", "light");
  20  |   }, lang);
  21  |   if (useVirtualClock) await page.clock.install({ time: new Date("2026-10-28T00:00:00Z") });
  22  |   await page.goto("/");
  23  |   await page
  24  |     .getByRole("button", { name: /^(Play demo|Stop demo|播放演示|停止演示)$/ })
  25  |     .scrollIntoViewIfNeeded();
  26  |   const iframe = page.locator('iframe[src*="fresh=1"]');
  27  |   await iframe.scrollIntoViewIfNeeded();
  28  |   const frame = iframe.contentFrame();
> 29  |   await expect(frame.locator(composer)).toBeVisible();
      |                                         ^ Error: expect(locator).toBeVisible() failed
  30  |   // Keep the controls and the app in view together; an offscreen walkthrough waits on visibility.
  31  |   await iframe
  32  |     .locator("xpath=../..")
  33  |     .locator(":scope > div")
  34  |     .first()
  35  |     .evaluate((bar) =>
  36  |       window.scrollTo({
  37  |         top: bar.getBoundingClientRect().top + scrollY - 120,
  38  |         behavior: "instant",
  39  |       }),
  40  |     );
  41  |   return { iframe, frame };
  42  | }
  43  | 
  44  | for (const [lang, play, stop] of [
  45  |   ["en", "Play demo", "Stop demo"],
  46  |   ["zh", "播放演示", "停止演示"],
  47  | ]) {
  48  |   test(`plays, stops and restarts a single evolution round (${lang})`, async ({ page }) => {
  49  |     if (lang === "zh") await page.setViewportSize({ width: 390, height: 844 });
  50  |     const { frame } = await openHero(page, lang);
  51  |     const guide = frame.getByRole("dialog", {
  52  |       name: lang === "en" ? "Connect a model provider first" : "先连接一个模型供应商",
  53  |     });
  54  |     const passwordNotice = frame.getByText(
  55  |       lang === "en" ? /this account is using its initial password/i : /当前账号正在使用初始密码/,
  56  |     );
  57  |     await expect(frame.locator(composer)).not.toHaveValue("");
  58  |     await expect(guide).toHaveCount(0);
  59  |     await expect(passwordNotice).toHaveCount(0);
  60  |     const chart = workbenchPage(frame).locator("svg.ui-chart:visible").first();
  61  |     const evaluation = workbenchPage(frame).getByRole("heading", {
  62  |       name: lang === "en" ? "Docs QA v1" : "文档问答 v1",
  63  |       exact: true,
  64  |     });
  65  |     for (let step = 0; step < 65 && !(await evaluation.isVisible()); step++) {
  66  |       await page.clock.runFor(1500);
  67  |     }
  68  |     await expect(evaluation).toBeVisible();
  69  |     await page.clock.runFor(600);
  70  |     await page.clock.fastForward(15_000);
  71  |     if (lang === "en") {
  72  |       await expect(frame.locator('[data-pane="left"] [data-slot="composer"]')).toBeVisible();
  73  |       await expect(
  74  |         workbenchPage(frame.locator('[data-pane="right"]')).locator("svg.ui-chart").first(),
  75  |       ).toBeVisible();
  76  |     } else {
  77  |       await expect(
  78  |         frame.locator('[data-pane="left"]:visible, [data-pane="right"]:visible'),
  79  |       ).toHaveCount(0);
  80  |     }
  81  |     await expect(chart).toBeVisible();
  82  |     await page.getByRole("button", { name: stop, exact: true }).click();
  83  |     await expect(frame.locator(composer)).toHaveValue("");
  84  |     await expect(guide).toHaveCount(0);
  85  |     await expect(passwordNotice).toHaveCount(0);
  86  |     await page.getByRole("button", { name: play, exact: true }).click();
  87  |     await expect(frame.locator(composer)).not.toHaveValue("");
  88  |   });
  89  | }
  90  | 
  91  | test("the desktop walkthrough finishes with its conversation beside the score curve in real time", async ({
  92  |   page,
  93  | }) => {
  94  |   await page.setViewportSize({ width: 1280, height: 800 });
  95  |   const { frame } = await openHero(page, "en", false);
  96  |   const conversation = frame.locator('[data-pane="left"] [data-slot="composer"] textarea');
  97  |   const benchmark = workbenchPage(frame.locator('[data-pane="right"]'));
  98  |   await expect(benchmark.getByRole("heading", { name: "Docs QA v1", exact: true })).toBeVisible({
  99  |     timeout: 45_000,
  100 |   });
  101 |   await expect(benchmark.getByText("Score over time", { exact: true })).toBeVisible();
  102 |   await expect(conversation).toBeVisible();
  103 |   const plot = benchmark.locator("svg.ui-chart:visible").first();
  104 |   await expect(plot).toBeVisible();
  105 |   await expect
  106 |     .poll(() =>
  107 |       plot.evaluate(
  108 |         (svg) =>
  109 |           new Promise((resolve) => {
  110 |             const observer = new IntersectionObserver(
  111 |               ([entry]) => {
  112 |                 observer.disconnect();
  113 |                 resolve(entry.intersectionRatio);
  114 |               },
  115 |               { root: svg.ownerDocument.documentElement },
  116 |             );
  117 |             observer.observe(svg);
  118 |           }),
  119 |       ),
  120 |     )
  121 |     .toBeGreaterThan(0.99);
  122 |   const [inputBox, plotBox] = await Promise.all([conversation.boundingBox(), plot.boundingBox()]);
  123 |   expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(plotBox.x + 1);
  124 | });
  125 | 
  126 | test("the live homepage preview uses the new chat header and shortcut strip", async ({ page }) => {
  127 |   await page.emulateMedia({ reducedMotion: "reduce" });
  128 |   const { frame } = await openHero(page, "en");
  129 |   await expect(
```