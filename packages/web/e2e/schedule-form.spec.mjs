/**
 * A scheduled task made as a person does: say what to do, choose when, read the next run, and find
 * the same words on the row and the same days in the stored file.
 */
import { expect, test } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin, userFor } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

// High enough that the form isn’t held to the window: then its height is its fields’.
test.use({ timezoneId: "Asia/Shanghai", viewport: { width: 1440, height: 1000 } });

test("a task on days of the week: chosen in words, listed in the same words, kept to its days", async ({
  page,
}) => {
  await provisionAndLogin(page.request, userFor("workdayuser"), "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  await page.request.put(`${project}/models`, {
    data: { defaultModel: model, models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK }] },
  });
  await page.goto(`${BASE}/agents/default_agent?tab=schedules`);
  await page.getByRole("button", { name: "新建定时任务" }).click();
  await page.getByRole("menuitem", { name: /^自己填写/ }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("做什么").fill("把昨天的构建结果列出来");
  await expect(form.getByText(/^下次 (今天|明天) 9:00$/)).toBeVisible();

  const repeat = async (name) => {
    await form.getByRole("combobox", { name: "什么时候" }).click();
    await page.getByRole("option", { name, exact: true }).click();
  };
  const day = (name) => form.getByRole("button", { name, exact: true });
  // Another repeat has other fields: the form's top edge stays, and only the lower one moves.
  // It opens growing, so it is measured once that has ended.
  await form.evaluate((popup) => Promise.all(popup.getAnimations().map((a) => a.finished)));
  const daily = await form.boundingBox();
  const on = form.locator('[data-slot="toggle-group-item"][aria-pressed="true"]');
  // From every day, every week starts with one day; from the work week, with its five.
  await repeat("每周");
  await expect(on).toHaveCount(1);
  await repeat("工作日");
  await repeat("每周");
  await expect(on).toHaveCount(5);
  await expect.poll(async () => (await form.boundingBox()).height).toBeGreaterThan(daily.height);
  expect((await form.boundingBox()).y).toBe(daily.y);
  // The work week pressed again day by day: the row of days stays under the pointer.
  await expect(day("周五")).toHaveAttribute("aria-pressed", "true");
  await day("周五").click();
  await expect(day("周五")).toHaveAttribute("aria-pressed", "false");
  await day("周五").click();
  await expect(day("周五")).toHaveAttribute("aria-pressed", "true");
  await day("周三").click();
  await form.getByRole("button", { name: "创建", exact: true }).click();
  await expect(form).toBeHidden();

  const { schedules } = await (
    await page.request.get(`${project}/agents/default_agent/schedules`)
  ).json();
  expect(schedules).toHaveLength(1);
  expect(schedules[0]).toMatchObject({ period: "1d", days: ["mon", "tue", "thu", "fri"] });
  expect(schedules[0].startAt).toMatch(/T09:00:00\+08:00$/);
  await expect(page.getByText("把昨天的构建结果列出来")).toBeVisible();
  await expect(page.getByText(/^每周一、周二、周四、周五 9:00 · 下次 /)).toBeVisible();
});

for (const textSize of ["m", "xl"])
  test(`on a phone everything about when has its room, text size ${textSize}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await provisionAndLogin(page.request, userFor(`phoneform${textSize}`), "password123");
    await setAccountPrefs(page.request, { textSize });
    await page.goto(`${BASE}/agents/default_agent?tab=schedules`);
    await page.getByRole("button", { name: "新建定时任务" }).click();
    await page.getByRole("menuitem", { name: /^自己填写/ }).click();
    const form = page.getByRole("dialog");
    const choose = async (repeat) => {
      await form.getByRole("combobox", { name: "什么时候" }).click();
      await page.getByRole("option", { name: repeat, exact: true }).click();
    };
    await choose("每周");
    const days = form.locator('[data-slot="toggle-group-item"]');
    await expect(days).toHaveCount(7);
    const field = await form.getByLabel("做什么").boundingBox();
    for (const day of await days.all()) {
      const box = await day.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(field.x + field.width + 1);
    }
    // Nothing of the interval is cut: neither the number between its two buttons nor the unit.
    await choose("每隔一段时间");
    const cut = await form.evaluate((dialog) =>
      [
        ...dialog.querySelectorAll(
          '[data-slot="number-input-group"], [data-slot="number-input-input"], [data-slot="select-value"], .pk-date-picker-value',
        ),
      ].map((part) => part.scrollWidth - part.clientWidth),
    );
    expect(Math.max(...cut)).toBeLessThanOrEqual(0);
  });
