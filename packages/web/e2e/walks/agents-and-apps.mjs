/**
 * What the walks do with Agents and apps, in both languages, by the words a person reads on
 * screen: make an Agent, talk to it, open an app and go back to it, and put both away. The words are the same in every release since 0.2.21; one that changes gets
 * its old spelling here.
 */
import { WORDS as CONVERSATION, expect, finishedReplies } from "./conversation.mjs";

export const WORDS = {
  en: {
    agents: "Agents",
    appCenter: "App Center",
    apps: "Apps",
    close: "Close",
    newChat: "New chat",
    createManually: "Create manually",
    createAgent: "Create agent",
    name: "Name",
    agentId: "Agent id",
    create: "Create",
    deleteAgent: "Delete agent",
    delete: "Delete",
    removeApp: "Remove from the App Center",
  },
  zh: {
    agents: "智能体",
    appCenter: "应用中心",
    apps: "应用",
    close: "关闭",
    newChat: "新建对话",
    createManually: "手动创建",
    createAgent: "创建 Agent",
    name: "名称",
    agentId: "Agent id",
    create: "创建",
    deleteAgent: "删除 Agent",
    delete: "删除",
    removeApp: "从应用中心移除",
  },
};

/** A field whose name starts with its label: the hint under it is part of the name. */
export const labelled = (label) => new RegExp(`^${label}(?= |$)`);

/** Opens a page from its link in the sidebar. */
export const openPage = ({ page, lang }, name) =>
  page.getByRole("link", { name: labelled(WORDS[lang][name]) }).click();

/** Opens an app from its tile in the App Center, and returns what is inside its window. */
export async function openApp(ctx, title) {
  await openPage(ctx, "appCenter");
  await appTile(ctx, title).click();
  return appWindow(ctx, title);
}

const appTile = ({ page }, title) =>
  page.locator("li[data-app]").getByRole("button", { name: new RegExp(`^${title}(?=[, ，]|$)`) });

/** Takes an app's tile off the App Center, from the tile's own menu. */
export async function removeApp(ctx, title) {
  await openPage(ctx, "appCenter");
  await appTile(ctx, title).click({ button: "right" });
  await ctx.page.getByRole("menuitem", { name: WORDS[ctx.lang].removeApp, exact: true }).click();
  await expect(appTile(ctx, title)).toHaveCount(0);
}

export const appWindow = ({ page }, title) =>
  page.getByRole("region", { name: title, exact: true }).frameLocator("iframe");

/** Writes `text` into the conversation on screen. */
export async function write({ page, lang }, text) {
  const box = page.getByRole("textbox", { name: CONVERSATION[lang].message });
  // The page takes a moment to settle, and what is typed before then is gone.
  await expect(async () => {
    await box.fill(text);
    await page.waitForTimeout(500);
    await expect(box).toHaveValue(text, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

/** Presses Enter on what is written; it is a conversation once it has an address of its own. */
export async function send({ page, lang }) {
  await page.getByRole("textbox", { name: CONVERSATION[lang].message }).press("Enter");
  await expect(page).toHaveURL(/\/chat\/(?!new)/);
}

/** Waits until the last of `count` messages has its whole answer. */
export const answered = (ctx, count) =>
  expect(finishedReplies(ctx)).toHaveCount(count, { timeout: ctx.waitMs });

/** Presses "New chat" on the Agent's card. */
export async function startChatWith(ctx, agent) {
  await openPage(ctx, "agents");
  await agentCard(ctx, agent)
    .getByRole("button", { name: WORDS[ctx.lang].newChat, exact: true })
    .click();
  await expect(
    ctx.page.getByRole("textbox", { name: CONVERSATION[ctx.lang].message }),
  ).toBeVisible();
}

const agentCard = ({ page }, name) =>
  page.locator("[data-agent-card]").filter({ has: page.getByRole("link", { name, exact: true }) });

export async function createAgent(ctx, { name, id }) {
  const { page, lang } = ctx;
  const words = WORDS[lang];
  await openPage(ctx, "agents");
  await page.getByRole("button", { name: words.createManually, exact: true }).first().click();
  const form = page.getByRole("dialog", { name: words.createAgent });
  await form.getByRole("textbox", { name: labelled(words.name) }).fill(name);
  await form.getByRole("textbox", { name: words.agentId, exact: true }).fill(id);
  await form.getByRole("button", { name: words.create, exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
}

export async function deleteAgent(ctx, name) {
  const { page, lang } = ctx;
  const words = WORDS[lang];
  await openPage(ctx, "agents");
  const card = agentCard(ctx, name);
  await card.getByRole("button", { name: words.deleteAgent, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: words.delete, exact: true }).click();
  await expect(card).toHaveCount(0);
}

/** Goes back to the conversation `ctx.conversation` with its row in the sidebar. */
export async function openConversation({ page, conversation }) {
  const id = new URL(conversation).pathname.split("/").at(-1);
  await page.locator(`[data-session-id="${id}"]`).click();
  await expect(page).toHaveURL(conversation);
}

/** The row of an app that is open, under Apps in the sidebar. */
const appRow = ({ page, lang }, title) =>
  page
    .getByRole("navigation", { name: WORDS[lang].apps, exact: true })
    .getByRole("listitem")
    .filter({ hasText: title });

export async function switchToApp(ctx, title) {
  await appRow(ctx, title).getByRole("button").first().click();
  return appWindow(ctx, title);
}

export const closeApp = (ctx, title) =>
  appRow(ctx, title).getByRole("button", { name: WORDS[ctx.lang].close, exact: true }).click();
