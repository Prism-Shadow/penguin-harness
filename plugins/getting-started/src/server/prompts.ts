/** The messages the guide fills in. Each is sent only when the reader presses Send. */
import type { GuidePrompt } from "../types.js";

export const FIRST_MESSAGE: GuidePrompt = {
  text: "What can you do for me here? Give me three examples I could try today, one line each.",
  textZh: "你能在这里帮我做什么？举三个我今天就能试的例子，每个一句话。",
};

/** Changing an app that is there: the reader picks the change, and the app is checked after it. */
export function changeAppPrompt(app: { title: string; titleZh?: string }): GuidePrompt {
  return {
    text: `I want to change the "${app.title}" app to suit me. Tell me in one line what it does, suggest three small changes, and wait for me to pick one. Then make it and check that the app still works.`,
    textZh: `我想把「${app.titleZh ?? app.title}」这个应用改得更合我用。先用一句话说它是做什么的，再提三个小改动，等我选一个；改好后检查应用还能正常使用。`,
  };
}

/** With no app to change yet, a small one is made. */
export const MAKE_APP: GuidePrompt = {
  text: "Make me a small app: a daily checklist where I can add items, tick them off and clear the finished ones. Keep it simple, put it in the App Center, and check that it works.",
  textZh:
    "给我做一个小应用：每日清单，可以添加事项、勾掉、清除已完成的。做得简单一些，放进应用中心，并检查它能正常使用。",
};
