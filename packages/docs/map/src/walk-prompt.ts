/** What to hand to an Agent so that it walks a scenario on screen, made from the scenario's steps. */
import type { Text, Walk } from "./types";

const WORDS = {
  zh: {
    task: (title: string) =>
      `请像用户一样，在 PenguinHarness 的界面上走一遍「${title}」。用浏览器操作界面，不要用命令或接口代替。只动你在这里新建的东西，不发布，也不给别人发消息。每一步看到写明的结果，再做下一步；看不到就记下原因、停在那里，然后做清理。`,
    needs: "开始前：",
    see: " 应看到：",
    cleanUp: "清理：",
    report: (steps: number) =>
      `最后报告：${steps} 步里走通了几步，花了多少美元（在成本中心里看），从第一步到最后一步用了多少秒，以及没走通的原因。`,
  },
  en: {
    task: (title: string) =>
      `Walk "${title}" on the screen of PenguinHarness as a user would. Work the interface in a browser; do not use commands or the API instead. Touch only what you make here, publish nothing and write to nobody else. Go on when you see what a step says you should see; if you do not, note why, stop there, and clean up.`,
    needs: "Before you start: ",
    see: " You should see: ",
    cleanUp: "Clean up: ",
    report: (steps: number) =>
      `Report at the end: how many of the ${steps} steps worked, the cost in US dollars (read it in the Cost Center), the seconds from the first step to the last, and why a step failed.`,
  },
} as const;

export function walkPrompt(
  title: Text,
  { needs, steps, cleanUp }: Pick<Walk, "needs" | "steps"> & Partial<Pick<Walk, "cleanUp">>,
  locale: keyof Text,
): string {
  const words = WORDS[locale];
  return [
    words.task(title[locale]),
    ...(needs ? [words.needs + needs[locale]] : []),
    ...steps.map((step, at) => `${at + 1}. ${step.do[locale]}${words.see}${step.see[locale]}`),
    ...(cleanUp ? [words.cleanUp + cleanUp[locale]] : []),
    words.report(steps.length),
  ].join("\n");
}
