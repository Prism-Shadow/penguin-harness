/**
 * What the walks do in a conversation, in both languages, by the words a person reads on screen:
 * start one, open a panel of its right sidebar, give it a daily task, and put both away again.
 * The words are the same in every release since 0.2.21; one that changes gets its old spelling here.
 */
import { expect as base } from "@playwright/test";

/** A walk also runs outside the test runner, whose configuration sets this there. */
export const expect = base.configure({ timeout: 20_000 });

export const WORDS = {
  en: {
    newChat: "New chat",
    message: /^Type a message/,
    send: "Send",
    rightSidebar: "Right sidebar",
    addPanel: "Add panel",
    scheduledTasks: "Scheduled tasks",
    createManually: "Create manually",
    newTask: "New scheduled task",
    name: "Name",
    period: "Period",
    prompt: "Prompt",
    startAt: "Start at",
    today: "Today",
    time: "Time",
    hour: "Hour",
    minute: "Minute",
    dayPeriod: "AM/PM",
    done: "Done",
    create: "Create",
    everyDay: "Every day at",
    moreActions: "More actions",
    delete: "Delete",
    copyReply: "Copy reply",
    archive: "Archive",
  },
  zh: {
    newChat: "新建对话",
    message: /^输入消息/,
    send: "发送",
    rightSidebar: "右侧栏",
    addPanel: "添加面板",
    scheduledTasks: "定时任务",
    createManually: "手动创建",
    newTask: "新建定时任务",
    name: "名称",
    period: "周期",
    prompt: "Prompt",
    startAt: "开始时间",
    today: "今天",
    time: "时间",
    hour: "小时",
    minute: "分钟",
    dayPeriod: null,
    done: "完成",
    create: "创建",
    everyDay: "每天",
    moreActions: "更多操作",
    delete: "删除",
    copyReply: "复制回复",
    archive: "归档",
  },
};

/** Presses "New chat" in the sidebar, types `text` and sends it. */
export async function startConversation({ page, lang }, text) {
  const words = WORDS[lang];
  await page.getByRole("button", { name: words.newChat, exact: true }).first().click();
  const send = page.getByRole("button", { name: words.send, exact: true });
  const started = /\/chat\/(?!new)/;
  // The new page takes a moment to settle: what a script types into it before then is gone, and
  // Send does nothing until the page knows its Agent. A person would press again, and so does this.
  await expect(async () => {
    if (started.test(page.url())) return;
    await page.getByRole("textbox", { name: words.message }).fill(text);
    await expect(send).toBeEnabled({ timeout: 1_000 });
    await send.click();
    await expect(page).toHaveURL(started, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

/** The mark of a reply that is complete: its "Copy reply" button. One per message sent. */
export const finishedReplies = ({ page, lang }) =>
  page.getByRole("button", { name: WORDS[lang].copyReply, exact: true });

/** Opens `panel` from the right sidebar's list, or with its "+" when another panel is in view. */
export async function openPanel({ page, lang }, panel) {
  const words = WORDS[lang];
  const toggle = page.getByRole("button", { name: words.rightSidebar, exact: true });
  const add = page.getByRole("button", { name: words.addPanel, exact: true });
  if (!(await add.isVisible())) await toggle.click();
  const listed = page.getByTestId("dock").getByRole("button", { name: panel, exact: true });
  await expect(listed.or(add).first()).toBeVisible();
  if (await listed.first().isVisible()) return listed.first().click();
  await add.click();
  await page.getByRole("menuitem", { name: panel, exact: true }).click();
}

/**
 * Gives the conversation on screen a daily task that starts two minutes from now: name, period,
 * prompt, then today and the time in the picker.
 */
export async function createDailyTask({ page, lang }, { name, prompt }) {
  const words = WORDS[lang];
  await openPanel({ page, lang }, words.scheduledTasks);
  await page.getByRole("button", { name: words.createManually, exact: true }).click();
  const form = page.getByRole("dialog", { name: words.newTask });
  await form.getByRole("textbox", { name: words.name }).fill(name);
  await form.getByRole("textbox", { name: words.period }).fill("1d");
  await form.getByRole("textbox", { name: words.prompt }).fill(prompt);

  await form.getByRole("button", { name: new RegExp(`^${words.startAt}`) }).click();
  const picker = page.getByRole("dialog", { name: words.startAt });
  await picker.getByRole("button", { name: words.today, exact: true }).click();
  await picker.getByRole("button", { name: new RegExp(`^${words.time}`) }).click();
  // A start that is already past, which today at 00:01 is just before midnight, costs a daily task
  // nothing: it runs at that time tomorrow.
  const start = new Date(Date.now() + 2 * 60_000);
  const turn = async (wheel, value, keys) => {
    const spin = picker.getByRole("spinbutton", { name: wheel, exact: true });
    if ((await spin.getAttribute("aria-valuenow")) === String(value)) return;
    await spin.focus();
    await page.keyboard.type(keys);
    await expect(spin).toHaveAttribute("aria-valuenow", String(value));
  };
  const two = (n) => String(n).padStart(2, "0");
  const [hour, minute] = [start.getHours(), start.getMinutes()];
  if (words.dayPeriod === null) await turn(words.hour, hour, two(hour));
  else await turn(words.hour, hour % 12 || 12, String(hour % 12 || 12));
  await turn(words.minute, minute, two(minute));
  if (words.dayPeriod !== null)
    await turn(words.dayPeriod, hour >= 12 ? 1 : 0, hour >= 12 ? "P" : "A");
  await picker.getByRole("button", { name: words.done, exact: true }).click();

  await form.getByRole("button", { name: words.create, exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText(
    `${words.everyDay} ${two(hour)}:${two(minute)}`,
  );
}

/** From the start of a daily task to the end of its first run: two minutes, and one look of the scheduler. */
export const FIRST_RUN_MS = 150_000;

/** Deletes the task from the panel, which is in view. */
export async function deleteTask({ page, lang }, name) {
  const words = WORDS[lang];
  const row = page.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: words.moreActions, exact: true }).click();
  await page.getByRole("menuitem", { name: words.delete, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: words.delete, exact: true }).click();
  await expect(row).toHaveCount(0);
}

/** Archives the conversation on screen from the menu of its row in the sidebar. */
export async function archiveConversation({ page, lang }) {
  // An open panel puts its own name behind the conversation's in the address.
  const [id] = /session-\d[\w-]+/.exec(page.url());
  const row = page.locator(`[data-session-id="${id}"]`);
  await row.click({ button: "right" });
  // The row has a button of the same name while the mouse is over it; the menu stands after it.
  await expect(page.getByRole("button", { name: WORDS[lang].archive, exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: WORDS[lang].archive, exact: true }).last().click();
  await expect(row).toHaveCount(0);
}
