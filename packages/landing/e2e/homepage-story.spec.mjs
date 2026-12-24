import { expect, test } from "@playwright/test";

for (const [lang, headline, subtitle, apps, steps] of [
  [
    "en",
    "More efficient, safer AI agents, powered by RSI",
    "The unified self-evolving foundation for agent apps, dozens of times cheaper.",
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
    "RSI 赋能更高效、更安全的 AI 智能体",
    "Agent 应用的统一自进化底座，成本降低几十倍",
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
      // The tagline is plain text, with no link inside it.
      await expect(page.locator(".hero-automation a")).toHaveCount(0);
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
      await expect(catalogue.locator("dt")).toHaveText([/^1000\+/, /^20\+/, /^20\+/]);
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
        lang === "en"
          ? "Describe an agent app in a sentence, with hot reload"
          : "一句话生成 Agent 应用，支持热更新",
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

// After the hero the page answers three questions in order, each a question over its answer: one
// Harness OS schedules coding and operations agents together, every app reaches every RSI toolkit
// through PenguinHarness, and the App Center generates apps; the self-evolution workbench follows.
// Under reduced motion both diagrams rest on their finished state, in both languages, at a
// phone's width and a desktop's, without the page scrolling sideways.
for (const [lang, width, kinds] of [
  [
    "en",
    1440,
    ["Coding agent", "Operations agent", "Coding agent", "Operations agent", "Operations agent"],
  ],
  ["zh", 390, ["编码 Agent", "运营 Agent", "编码 Agent", "运营 Agent", "运营 Agent"]],
]) {
  test(`the three questions follow the hero and their diagrams rest finished (${lang}, ${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), lang);
    await page.goto("/");
    await expect(page.locator("#rsi")).toBeAttached();
    const anchors = await page
      .locator("main .section-anchor")
      .evaluateAll((els) => els.map((el) => el.id));
    const order = ["harness-os", "rsi", "cases", "self-evolution", "compare", "benchmark"];
    expect(anchors.filter((id) => order.includes(id))).toEqual(order);
    for (const id of ["harness-os", "rsi", "cases"]) {
      await expect(page.locator(`#${id} > div > p`).first()).toHaveText(/[?？]$/);
    }
    const scheduler = page.locator("#harness-os [data-story-diagram]");
    await expect(scheduler.locator(".sched-figure")).toHaveText("1,642,300 / 2,000,000");
    await expect(scheduler.locator("[data-state]")).toHaveCount(5);
    await expect(scheduler.locator('[data-state="done"]')).toHaveCount(5);
    await expect(scheduler.locator(".sched-kind")).toHaveText(kinds);
    await expect(scheduler.getByText("Agent Memory", { exact: true }).first()).toBeVisible();
    const rsi = page.locator("#rsi [data-story-diagram]");
    await expect(rsi.locator(".rsi-score")).toHaveText(["81", "77", "84", "79", "75", "82"]);
    await expect(rsi.locator(".rsi-algos li")).toHaveCount(10);
    await expect(rsi.locator(".rsi-card strong")).toHaveText("PenguinHarness");
    await expect(page.locator("main animateMotion")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

// The RSI fan's work dots exist only while it is in view: none offscreen, some in view, none
// again once the page scrolls back to the top.
test("the RSI fan carries work only while it is in view", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  await page.goto("/");
  const fan = page.locator("#rsi [data-story-diagram]");
  await expect(fan).toHaveAttribute("data-fan", "true");
  await expect(fan).toHaveAttribute("data-active", "false");
  await expect(fan.locator("animateMotion")).toHaveCount(0);
  await fan.scrollIntoViewIfNeeded();
  await expect(fan).toHaveAttribute("data-active", "true");
  await expect(fan.locator("animateMotion")).not.toHaveCount(0);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(fan).toHaveAttribute("data-active", "false");
  await expect(fan.locator("animateMotion")).toHaveCount(0);
});
