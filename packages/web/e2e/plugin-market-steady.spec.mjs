/**
 * The plugin market while a source is slow or out of reach, against the real server; only the
 * registry's answer is made up.
 *
 * - Given a source still loading, when it answers late with a plugin while another one fails, then
 *   no row the reader sees has moved: the late plugin and both notices stand after the list.
 * - When a search is cleared again, then the list is the one from before it; when the reader picks
 *   a category and comes back, then the late plugin is among the others.
 * - Given a source that failed, when a search finds nothing, then the empty state names it, and its
 *   Retry asks the server to read the source again.
 * - A package for another system stands under a heading that says so, with that system as its line
 *   and nothing to press.
 * - On a phone a row's button stands beside its name, and under it at the largest text.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const REGISTRY = "/api/plugins/registry";
const slow = "https://slow.example/index.json";
const down = "https://down.example/index.json";
const entry = (name, more = {}) => ({
  name: "@example/" + name,
  title: name,
  version: "1.0.0",
  description: "Sorts letters by hand.",
  authors: [],
  license: "MIT",
  offline: { version: "1.0.0", library: true, modules: false },
  ...more,
});

test("what a slow source brings, and what a failed one says, moves no row of the market", async ({
  page,
}) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const wire = await watchSocket(page);
  const real = await (await page.request.get(REGISTRY)).json();
  const shipped = [
    ...real.plugins,
    entry("alpha-away", { os: ["sunos"], onlyOn: ["sunos"] }),
    entry("early-letters"),
  ];
  const answer = { status: 200, body: { plugins: shipped, failures: [], pending: [slow, down] } };
  wire.answer("GET", /^\/api\/plugins\/registry(\?retry=1)?$/, answer);
  const asked = [];
  wire.onCall((call) => {
    if (call.path.startsWith(REGISTRY)) asked.push(call.path);
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/plugins");
  const row = (name) => page.locator(`[data-plugin="${name}"]`);
  const group = (id) => page.locator(`[data-market-group="${id}"]`);
  await expect(group("offers").locator(row("early-letters"))).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/still loading|Loading/i).first()).toBeAttached();

  // Another system's package: not among the offers, its system as the line, no button.
  await expect(group("offers").locator(row("alpha-away"))).toHaveCount(0);
  await expect(group("elsewhere")).toContainText("Not for this machine");
  await expect(group("elsewhere").locator("[data-market-action]")).toHaveCount(0);
  const away = group("elsewhere").locator(row("alpha-away"));
  await expect(away).toContainText(/Runs only on/);
  await expect(away.locator("[data-market-action]")).toHaveCount(0);
  // Nor in its details.
  await away.locator("[data-store-open]").click();
  const detail = page.getByRole("dialog");
  await expect(detail).toContainText(/Runs only on/);
  await expect(detail.getByRole("button", { name: /^Install/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  const places = () =>
    page
      .locator("[data-plugin]")
      .evaluateAll((rows) =>
        rows.map((el) => [el.dataset.plugin, Math.round(el.getBoundingClientRect().top)]),
      );
  const before = await places();
  answer.body = {
    plugins: [...shipped, entry("aa-late-letters")],
    failures: [{ source: down, error: "connect ETIMEDOUT" }],
    pending: [],
  };
  await expect(group("later").locator(row("aa-late-letters"))).toBeAttached({ timeout: 20_000 });
  const after = await places();
  expect(after.slice(0, before.length)).toEqual(before);
  expect(after.map(([name]) => name).at(-1)).toBe("aa-late-letters");
  const notice = page.getByRole("alert").filter({ hasText: "source" });
  await expect(notice).toBeAttached();
  const [last, said] = await Promise.all([
    row("aa-late-letters").boundingBox(),
    notice.boundingBox(),
  ]);
  expect(said.y).toBeGreaterThan(last.y + last.height);

  // Nothing found: the source that failed is the likely reason, and can be read again from here.
  const search = page.getByPlaceholder("Search plugins");
  await search.fill("zzz");
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(page.locator("[data-plugin]")).toHaveCount(0);
  await expect(page.locator('[data-slot="empty"]')).toContainText("source");
  await expect(retry).toHaveCount(1);
  asked.length = 0;
  await retry.click();
  await expect.poll(() => asked).toContain(REGISTRY + "?retry=1");

  // Cleared, the list is as it was. After another category the late one is an offer like the others.
  await search.fill("");
  await expect(group("later").locator(row("aa-late-letters"))).toBeAttached();
  expect((await places()).map(([name]) => name)).toEqual(after.map(([name]) => name));
  await page.getByRole("tab").nth(1).click();
  await expect(row("aa-late-letters")).toHaveCount(0);
  await page.getByRole("tab").first().click();
  await expect(group("offers").locator(row("aa-late-letters"))).toBeAttached();
  await expect(group("later")).toHaveCount(0);

  // On a phone a row's button stands beside its name; under it only at the largest text.
  await page.setViewportSize({ width: 390, height: 844 });
  const offer = group("offers").locator(row("early-letters"));
  const under = async () => {
    const [name, button] = await Promise.all([
      offer.locator("[data-store-open]").evaluate((el) => el.getBoundingClientRect().toJSON()),
      offer.locator("[data-market-action]").evaluate((el) => el.getBoundingClientRect().toJSON()),
    ]);
    return button.top > name.bottom;
  };
  await expect.poll(under).toBe(false);
  await setAccountPrefs(page.request, { lang: "en", textSize: "xl" });
  await page.reload();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await expect.poll(under).toBe(true);
});
