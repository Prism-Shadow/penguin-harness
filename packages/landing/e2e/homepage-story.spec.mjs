import { expect, test } from "@playwright/test";

for (const [lang, headline, subtitle, apps, steps] of [
  [
    "en",
    "From Vibe-Coding to Vibe-Finetuning",
    "Unified Self-Evolving Foundation for Millions of AI Apps.",
    [
      "Competitor Watch",
      "Inventory",
      "Weekly Report",
      "Brand Monitor",
      "Quote Builder",
      "Security Audit",
      "Ops Alerts",
      "Study Coach",
      "Contract Ledger",
    ],
    ["Evaluating", "Improving", "Retesting", "Next round"],
  ],
  [
    "zh",
    "从 许愿式编程 到 许愿式调优",
    "千万个 AI 应用的统一自进化底座",
    [
      "竞品监测",
      "库存管理",
      "周报生成",
      "舆情监控",
      "报价单",
      "安全巡检",
      "运维告警",
      "错题本",
      "合同台账",
    ],
    ["评估中", "改进中", "复测中", "下一轮"],
  ],
]) {
  for (const width of [320, 1280]) {
    test(`the homepage keeps both listings and its app and evaluation diagrams readable in ${lang} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({
        reducedMotion: "reduce",
        colorScheme: width === 320 ? "dark" : "light",
      });
      await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), lang);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("PenguinHarness");
      await expect(page.locator(".hero-positioning")).toHaveText(headline);
      await expect(page.locator(".hero-automation")).toHaveText(subtitle);
      const backdrop = page.locator(".neon-bg");
      await expect(backdrop).toHaveCSS("pointer-events", "none");
      await expect(backdrop.locator(".neon-blob").first()).toHaveCSS("animation-name", "none");
      const hero = page.locator("main section").first();
      const features = hero.locator("dl").first();
      await expect(features.locator("dd")).toHaveCount(3);
      await expect(features.locator("dd").last()).toHaveText(
        lang === "en" ? "First self-improving harness" : "首个自进化 Harness",
      );
      const catalogue = hero.locator("dl").nth(1);
      await expect(catalogue.locator("dt")).toHaveText([/^1000\+/, /^10\+/, /^20\+/]);
      await expect(catalogue.locator('a[href="https://arxiv.org/abs/2309.03409"]')).toBeVisible();
      await expect(page.locator("main video")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Play demo|播放演示/ }).first()).toBeVisible();
      const watcha = page.locator('a[href="https://watcha.cn/products/penguinharness"]');
      const hunt = page.locator('a[href="https://www.producthunt.com/products/penguinharness"]');
      await expect(watcha.locator("img")).toHaveAttribute(
        "src",
        "https://watcha.cn/api/v2/products/penguinharness/badge?style=1&dark=false",
      );
      const [left, right] = await Promise.all([hunt.boundingBox(), watcha.boundingBox()]);
      expect(left.x + left.width).toBeLessThanOrEqual(right.x);
      expect(Math.abs(left.y - right.y)).toBeLessThan(1);
      expect(right.x + right.width).toBeLessThanOrEqual(width);
      const appsDiagram = page.locator("#cases [data-story-diagram]");
      const platform = page.locator("#self-evolution [data-story-diagram]");
      await expect(page.locator("#cases h2")).toHaveText(
        lang === "en" ? "Build a self-evolving Harness OS" : "搭建自进化的 Harness OS",
      );
      await expect(platform.locator(".scene-workflow-pane")).toBeVisible();
      await expect(platform).not.toContainText("GDPEVO Essential");
      await expect(page.locator("#self-evolution figure")).toHaveCount(3);
      for (const app of apps) {
        await expect(appsDiagram.getByText(app, { exact: true })).toBeVisible();
      }
      await expect(
        appsDiagram.getByText(lang === "en" ? "Installed in Harness OS" : "已装入 Harness OS"),
      ).toBeVisible();
      const phases = platform.locator('[data-agent-loop] [aria-current="step"]');
      await expect(phases).toHaveText(steps);
      await expect(platform.locator(".evo-loop-arrow").first()).toHaveCSS(
        "transition-duration",
        "0s",
      );
      await expect(platform.locator("[data-agent-loop]")).toHaveCount(4);
      await expect(platform.locator("animateMotion")).toHaveCount(0);
      for (const diagram of [appsDiagram, platform]) {
        await expect(diagram.locator("a,button,[role=button]")).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
}

test("listing badges share the hero entrance and reserve their bounds through slow and failed artwork", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  let releaseHunt;
  let releaseWatcha;
  const hunt = new Promise((resolve) => {
    releaseHunt = resolve;
  });
  const watcha = new Promise((resolve) => {
    releaseWatcha = resolve;
  });
  await page.route("https://api.producthunt.com/widgets/**", async (route) => {
    await hunt;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="250" height="54"><rect width="250" height="54" fill="white"/></svg>',
    });
  });
  await page.route("https://watcha.cn/api/**", async (route) => {
    await watcha;
    await route.abort();
  });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const product = page.getByRole("link", { name: "PenguinHarness on Product Hunt" });
    const other = page.getByRole("link", { name: "PenguinHarness Watcha badge" });
    const row = product.locator("..");
    await expect(row).toContainText("Watcha");
    await expect(row).toHaveCSS("animation-name", "rise-in");
    await expect(product.locator("img")).toHaveAttribute("alt", "");
    await expect(product.locator("img")).toBeHidden();
    await expect(other.locator("img")).toBeHidden();
    await expect(product.getByText("Product Hunt")).toBeVisible();
    await expect(other.getByText("Watcha")).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(row).toHaveCSS("animation-name", "none");
    const initial = await row.boundingBox();
    releaseHunt();
    await expect(product.locator("img")).toBeVisible();
    releaseWatcha();
    await expect.poll(() => other.locator("img").evaluate((img) => img.complete)).toBe(true);
    await expect(other.locator("img")).toBeHidden();
    await expect(other.getByText("Watcha")).toBeVisible();
    expect(await row.boundingBox()).toEqual(initial);
    await other.focus();
    await other.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
  } finally {
    releaseHunt();
    releaseWatcha();
  }
});

// In view one clock turns every loop, each a stage apart, and the round a loop closes bumps its
// version and moves the curves. Switching to reduced motion leaves the finished run.
test("agent loops turn out of step, and each closed round bumps a version and the curves", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  await page.goto("/");
  const workbench = page.getByRole("group", { name: "Self-Evolution Workbench", exact: true });
  await workbench.scrollIntoViewIfNeeded();
  const phases = workbench.locator('[data-agent-loop] [aria-current="step"]');
  const versions = workbench.locator("[data-agent-version]");
  const accuracy = workbench.locator("figure").first().locator(".evo-chart-value");
  await expect(phases).toHaveText(["Evaluating", "Improving", "Retesting", "Next round"]);
  await expect(versions).toHaveText(["v7", "v7", "v7", "v7"]);
  await expect(accuracy).toHaveText("79.0");
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(workbench).toHaveAttribute("data-active", "true");
  await expect(versions).toHaveText(["v1", "v1", "v1", "v1"]);
  await expect(accuracy).toHaveText("46.0");
  await page.clock.runFor(550);
  await expect(phases).toHaveText(["Improving", "Retesting", "Next round", "Evaluating"]);
  await expect(versions).toHaveText(["v1", "v1", "v1", "v2"]);
  await expect(accuracy).toHaveText("47.8");
  await page.clock.runFor(1500);
  await expect(phases).toHaveText(["Evaluating", "Improving", "Retesting", "Next round"]);
  await expect(versions).toHaveText(["v2", "v2", "v2", "v2"]);
  await expect(accuracy).toHaveText("53.0");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.runFor(5500);
  await expect(versions).toHaveText(["v7", "v7", "v7", "v7"]);
});

// A run opens with room for the generated apps: each sentence adds one, building, then installed.
test("app center generates a run of apps and installs each", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  await page.goto("/");
  const appCenter = page.getByRole("group", { name: "App Center", exact: true });
  await appCenter.scrollIntoViewIfNeeded();
  const count = appCenter.locator("[data-app-count]");
  await expect(count).toHaveText("32");
  await expect(appCenter.locator('[data-app-state="building"]')).toHaveCount(0);
  await expect(appCenter.getByText("Installed in Harness OS")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(appCenter).toHaveAttribute("data-active", "true");
  await expect(count).toHaveText("23");
  await expect(appCenter.getByText("Generating app…")).toBeVisible();
  await expect(appCenter.getByText("Competitor Watch", { exact: true })).toBeVisible();
  await expect(appCenter.locator('[data-app-state="building"]')).not.toHaveCount(0);
  await expect(appCenter.locator('[data-app-state="landed"]')).not.toHaveCount(0);
  await expect.poll(async () => Number(await count.textContent())).toBeGreaterThan(24);
});

// After the App Center the page tells the film's story one beat per section, and under reduced
// motion every scene rests on its finished state, in both languages, at a phone's width and a
// desktop's, without the page scrolling sideways.
for (const [lang, width] of [
  ["en", 1440],
  ["zh", 390],
]) {
  test(`the film's story follows the App Center and rests finished (${lang}, ${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), lang);
    await page.goto("/");
    await expect(page.locator("#market")).toBeAttached();
    const anchors = await page
      .locator("main .section-anchor")
      .evaluateAll((els) => els.map((el) => el.id));
    const story = [
      "cases",
      "harness-os",
      "scheduler",
      "workflows",
      "shared-memory",
      "vibe-coding",
      "personal-os",
      "self-evolution",
      "rsi",
      "architecture",
      "compare",
      "market",
      "benchmark",
    ];
    expect(anchors.filter((id) => story.includes(id))).toEqual(story);
    await expect(page.locator("#scheduler .sched-figure").first()).toHaveText(
      "1,642,300 / 2,000,000",
    );
    await expect(page.locator("#scheduler [data-state]")).toHaveCount(5);
    await expect(page.locator('#scheduler [data-state="done"]')).toHaveCount(5);
    await expect(page.locator("#shared-memory [data-shown]")).toHaveCount(5);
    await expect(page.locator("#shared-memory .memory-metric strong")).toHaveText([
      "$0.16",
      "79.0",
    ]);
    await expect(page.locator("#rsi .rsi-score")).toHaveText(["81", "77", "84", "79", "75", "82"]);
    await expect(page.locator("#rsi .rsi-algos li")).toHaveCount(10);
    await expect(page.locator('#vibe-coding [data-app-state="landed"]')).toHaveCount(1);
    await expect(page.locator('#personal-os [data-state="done"]')).toHaveCount(4);
    await expect(page.locator("#market [data-published]")).toHaveCount(1);
    await expect(page.locator("main animateMotion")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
