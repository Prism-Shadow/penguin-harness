/**
 * A company's calendar, against the server as it runs.
 *
 * - Given a new event on workdays, when it is created, then the server keeps its days, and the
 *   month shows it from Monday to Friday and on no weekend.
 * - When only its name is changed and saved, then it keeps its days and its time.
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
  const form = page.getByRole("dialog");
  await form.getByPlaceholder("例如：早潮核对").fill("晨间折纸");
  await form.getByLabel("要做什么").fill("折好今天的纸船");
  await form.getByRole("combobox", { name: "什么时候" }).click();
  await page.getByRole("option", { name: "工作日", exact: true }).click();
  await form.getByRole("button", { name: "创建", exact: true }).click();
  await page.waitForTimeout(4000);
  console.log("LOOK", (await page.locator('[data-slot="toast"], [role="dialog"], [role="alert"]').allInnerTexts()).join(" || ").replaceAll("\n", " / "));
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
