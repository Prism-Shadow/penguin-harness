/**
 * A company's calendar, against the server as it runs.
 *
 * - Given a new event on workdays, when it is created, then the server keeps its days, and the
 *   month shows it from Monday to Friday and on no weekend.
 * - When only its name is changed and saved, then it keeps its days and its time.
 * - Given more events a day than fit, at the largest text, then every week of the month is whole
 *   in the window and says how many it leaves out.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openShellPage, shellPages } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const WORKDAYS = ["mon", "tue", "wed", "thu", "fri"];

test.use({ timezoneId: "Asia/Shanghai", viewport: { width: 1440, height: 1000 } });

test("an event on workdays stands on those days, and keeps them when it is renamed", async ({
  page,
}) => {
  const pages = await shellPages(page, `companycalendar${process.pid}`, "password123");
  await setAccountPrefs(page.request, { lang: "zh" });
  const calendar = pages.find(({ name }) => name === "company calendar");
  const [, , project, org] = calendar.path.split("/");
  const stored = async () => {
    const answer = await page.request.get(
      `${BASE}/api/projects/${project}/organizations/${org}/calendar`,
    );
    return (await answer.json()).events;
  };
  await openShellPage(page, calendar);

  await page.getByRole("button", { name: "新建日程", exact: true }).first().click();
  // Not by its role: the toast after a save has the same one.
  const form = page.locator('[data-slot="dialog-content"]');
  await form.getByPlaceholder("例如：早潮核对").fill("晨间折纸");
  await form.getByLabel("要做什么").fill("折好今天的纸船");
  await form.getByRole("combobox", { name: "什么时候" }).click();
  await page.getByRole("option", { name: "工作日", exact: true }).click();
  await form.getByRole("button", { name: "创建", exact: true }).click();
  await expect(form).toBeHidden();
  const [created, ...others] = await stored();
  expect(others).toEqual([]);
  expect(created).toMatchObject({ title: "晨间折纸", period: "1d", days: WORKDAYS });

  // Next month, which has whole weeks to come whatever today is.
  await page.getByRole("button", { name: "下一段", exact: true }).click();
  const events = page.getByRole("button", { name: /^晨间折纸/ }).filter({ visible: true });
  await expect.poll(() => events.count()).toBeGreaterThanOrEqual(20);
  const columns = await events.evaluateAll((all) =>
    all.map((event) => {
      const week = event.closest("[data-cal-week]").getBoundingClientRect();
      const { left, width } = event.getBoundingClientRect();
      return Math.floor(((left + width / 2 - week.left) / week.width) * 7);
    }),
  );
  expect([...new Set(columns)].sort()).toEqual([0, 1, 2, 3, 4]);

  await events.first().click();
  await form.getByPlaceholder("例如：早潮核对").fill("晨间折船");
  await form.getByRole("button", { name: "保存", exact: true }).click();
  await expect(form).toBeHidden();
  const [renamed] = await stored();
  const { period, days, startAt } = created;
  expect(renamed).toMatchObject({ title: "晨间折船", period, days, startAt });
});

test("a month with more than fits, at the largest text, shows all its weeks", async ({ page }) => {
  const pages = await shellPages(page, `companycalendarfull${process.pid}`, "password123");
  const calendar = pages.find(({ name }) => name === "company calendar");
  const [, , project, org] = calendar.path.split("/");
  const company = `${BASE}/api/projects/${project}/organizations/${org}`;
  const { employees } = await (await page.request.get(`${company}/chart`)).json();
  for (const hour of ["08", "10", "12", "14"]) {
    const made = await page.request.post(`${company}/calendar`, {
      headers: { origin: BASE },
      data: {
        agentId: employees[0].agentId,
        name: `fold-${hour}`,
        title: `折纸 ${hour}`,
        prompt: "折好今天的纸船",
        enabled: true,
        startAt: `2026-01-05T${hour}:00:00+08:00`,
        period: "1d",
      },
    });
    expect(made.status()).toBe(201);
  }
  await setAccountPrefs(page.request, { lang: "zh", textSize: "xl" });
  await page.setViewportSize({ width: 1440, height: 900 });
  // A month of five weeks, whenever this runs.
  await page.clock.setFixedTime("2027-01-15T09:00:00+08:00");
  await openShellPage(page, calendar);
  await expect(page.getByText(/^还有 \d+ 项$/).first()).toBeVisible();
  const cut = await page
    .locator("[data-cal-week]")
    .last()
    .evaluate((week) => {
      let page = week.parentElement;
      while (getComputedStyle(page).overflowY !== "auto") page = page.parentElement;
      return page.scrollHeight - page.clientHeight;
    });
  expect(cut).toBeLessThanOrEqual(1);
});
