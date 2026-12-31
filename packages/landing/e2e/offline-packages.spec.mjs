/**
 * The home page's offline CLI packages, with GitHub and the OSS mirror faked at the network.
 * Given a visitor who stays on the desktop tab, neither source is asked.
 * Given GitHub does not answer, the packages of every system link to the mirror's release.
 * Given GitHub answers and the mirror does not, they link to GitHub.
 */
import { test, expect } from "@playwright/test";

const OSS = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com";
const RELEASE = `${OSS}/releases/v9.9.9`;
const GITHUB = "https://github.com/Prism-Shadow/penguin-harness/releases/latest/download";

/** Fakes both sources; the returned list holds what was asked of them. */
async function sources(page, { github, mirror }) {
  const asked = [];
  const answer = (up, body) => (route) => {
    asked.push(route.request().url());
    return up
      ? route.fulfill({
          status: 200,
          headers: { "access-control-allow-origin": "*" },
          contentType: "application/json",
          body,
        })
      : route.abort();
  };
  await page.route(`${GITHUB}/**`, answer(github, ""));
  await page.route(
    `${OSS}/**`,
    answer(mirror, JSON.stringify({ schemaVersion: 1, tag: "v9.9.9", releaseBaseUrl: RELEASE })),
  );
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  return asked;
}

test("asks no source before the packages are shown", async ({ page }) => {
  const asked = await sources(page, { github: true, mirror: true });
  await page.goto("/#quickstart-desktop");
  await expect(page.locator('#quickstart a[href="/download"]')).toBeVisible();
  expect(asked).toEqual([]);
});

for (const [name, up, base] of [
  ["the mirror when GitHub does not answer", { github: false, mirror: true }, RELEASE],
  ["GitHub when the mirror does not answer", { github: true, mirror: false }, GITHUB],
]) {
  test(`links to ${name}`, async ({ page }) => {
    await sources(page, up);
    await page.goto("/#quickstart-install");
    const link = (file) => page.locator(`#quickstart a[href="${base}/${file}"]`);
    await expect(link("penguin-linux-x64.tar.gz")).toBeVisible();
    await page.locator("#quickstart").getByRole("tab", { name: "Windows" }).click();
    await expect(link("penguin-win32-x64.zip")).toBeVisible();
  });
}
