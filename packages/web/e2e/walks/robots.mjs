/**
 * The walk "Multimodal robots": a Feishu bot that sees a picture, draws from it, and writes first.
 *
 * `ctx.feishu` is the person's Feishu: `{ appId, appSecret, origin?, sent, say(text, picture) }`,
 * where `sent` lists what the bot sent as `{ type, text?, name?, data? }`. An `origin` is for a
 * stand-in, which the bot reaches by its "API domain". `ctx.imageRequests()`, where the caller can
 * tell, is how many pictures the Project's image model was asked for so far: an Agent can also paint
 * with a script, and nothing on screen says so. The rest of `ctx` is every walk's.
 */
import { readFileSync } from "node:fs";
import {
  FIRST_RUN_MS,
  archiveConversation,
  createDailyTask,
  deleteTask,
  expect,
  finishedReplies,
  openPanel,
  startConversation,
} from "./conversation.mjs";

/** https://penguin.ooo/practice/house.png, the picture the steps have the person send. */
export const PICTURE = readFileSync(
  new URL("../../../landing/public/practice/house.png", import.meta.url),
);

/** What the person writes, word for word as in the steps. */
export const SAY = {
  en: {
    first: "You are my drawing robot. I will write to you from Feishu. Now just say hello.",
    picture:
      "Use the image model to draw this place at night, from my picture. Put what you changed in note.md. Name both files in your reply.",
    daily: "Use the image model to draw a sunrise over the sea. Name the file in your reply.",
  },
  zh: {
    first: "你是我的画图机器人，我会在飞书里找你。现在先打个招呼。",
    picture: "用图像生成模型，照着这张图画出夜晚的样子，把改动写进 note.md。回复里写上两个文件名。",
    daily: "用图像生成模型画一张海上日出，回复里写上文件名。",
  },
};

export const TASK = "daily-picture";

const FEISHU = {
  en: {
    remoteControl: "Remote control",
    feishu: "Feishu",
    apiDomain: "API domain",
    save: "Save",
    enable: "Enable connection",
    connected: "Connected",
  },
  zh: {
    remoteControl: "远程控制",
    feishu: "飞书",
    apiDomain: "API 域名",
    save: "保存",
    enable: "启用连接",
    connected: "已连接",
  },
};

/** What the bot sent since the message number `from`. */
const sentSince = ({ feishu }, from, type) =>
  feishu.sent.slice(from).filter((message) => message.type === type);

/** Runs `step` and throws unless the image model was asked for a picture meanwhile. */
async function drawnByImageModel({ imageRequests }, step) {
  const before = await imageRequests?.();
  await step();
  if (imageRequests !== undefined) expect(await imageRequests()).toBeGreaterThan(before);
}

export async function prepare({ page }) {
  await page.goto("/chat/new");
}

export const steps = [
  async (ctx) => {
    await startConversation(ctx, SAY[ctx.lang].first);
    await expect(finishedReplies(ctx)).toHaveCount(1, { timeout: ctx.waitMs });
  },

  async (ctx) => {
    const { page, lang, feishu } = ctx;
    const words = FEISHU[lang];
    await openPanel(ctx, words.remoteControl);
    await page.getByRole("button", { name: words.feishu, exact: true }).click();
    await page.getByRole("textbox", { name: "App ID" }).fill(feishu.appId);
    await page.getByLabel("App Secret").fill(feishu.appSecret);
    if (feishu.origin !== undefined)
      await page.getByRole("textbox", { name: words.apiDomain }).fill(feishu.origin);
    await page.getByRole("button", { name: words.save, exact: true }).click();
    await page.getByRole("switch", { name: words.enable }).click();
    await expect(page.getByText(words.connected, { exact: true })).toBeVisible();
  },

  async (ctx) => {
    await drawnByImageModel(ctx, async () => {
      const from = ctx.feishu.sent.length;
      ctx.feishu.say(SAY[ctx.lang].picture, PICTURE);
      await expect
        .poll(() => sentSince(ctx, from, "image").length, { timeout: ctx.waitMs })
        .toBeGreaterThan(0);
      await expect
        .poll(() => sentSince(ctx, from, "file").map(({ name }) => name), { timeout: ctx.waitMs })
        .toContain("note.md");
    });
  },

  async (ctx) => {
    await expect(ctx.page.getByText(SAY[ctx.lang].picture)).toBeVisible();
    await expect(finishedReplies(ctx)).toHaveCount(2, { timeout: ctx.waitMs });
  },

  async (ctx) => {
    await createDailyTask(ctx, { name: TASK, prompt: SAY[ctx.lang].daily });
    ctx.sentBeforeTask = ctx.feishu.sent.length;
  },

  async (ctx) => {
    await drawnByImageModel(ctx, async () => {
      await expect
        .poll(() => sentSince(ctx, ctx.sentBeforeTask, "image").length, {
          timeout: FIRST_RUN_MS + ctx.waitMs,
          intervals: [500],
        })
        .toBeGreaterThan(0);
    });
  },
];

export async function cleanUp(ctx) {
  const { page, lang } = ctx;
  await deleteTask(ctx, TASK);
  await page.getByRole("tab", { name: FEISHU[lang].remoteControl }).click();
  await page.getByRole("switch", { name: FEISHU[lang].enable }).click();
  await expect(page.getByText(FEISHU[lang].connected, { exact: true })).toHaveCount(0);
  await archiveConversation(ctx);
}
