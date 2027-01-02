/** What is handed to an Agent so that it goes through a scenario of the reader's project. */
import type { Text } from "../../../docs/map/src/types";
import { METRICS } from "../../src/lib/map/metrics";
import type { OwnWalk } from "../../src/lib/map/metrics";
import { mapWords } from "../../src/lib/map/words";
import { page } from "./page-data";

const WORDS = {
  zh: {
    task: (project: string, title: string) =>
      `请在 ${project} 中完整执行一遍场景「${title}」。每一步看到写明的结果后再做下一步；看不到就记下原因并停在该步，然后清理。`,
    needs: "准备：",
    see: "\n   预期结果：",
    cleanUp: "清理：",
    how: "测量方法：",
    report: "最后报告以下数字，没有测量的写「未测」，不要估计：",
  },
  en: {
    task: (project: string, title: string) =>
      `Go through the scenario "${title}" of ${project} from start to end. Go on when you see what a step says you should see; if you do not, note why, stop there, and clean up.`,
    needs: "Before you start: ",
    see: "\n   Expected: ",
    cleanUp: "Clean up: ",
    how: "How it is measured: ",
    report:
      'Report these numbers at the end. Write "not measured" for what you did not measure; estimate nothing:',
  },
} as const;

export function walkPrompt(
  title: Text,
  { needs, steps, cleanUp, metrics, how }: OwnWalk,
  locale: keyof Text,
): string {
  const words = WORDS[locale];
  const { named } = mapWords[locale].scenarios;
  return [
    words.task(page.project.name, title[locale]),
    ...(needs ? [words.needs + needs[locale]] : []),
    ...steps.map((step, at) => `${at + 1}. ${step.do[locale]}${words.see}${step.see[locale]}`),
    ...(cleanUp ? [words.cleanUp + cleanUp[locale]] : []),
    ...(how ? [words.how + how[locale]] : []),
    words.report,
    ...METRICS.map((metric) => {
      const unit = metrics[metric].unit[locale];
      const name = named(
        mapWords[locale].scenarios.metrics[metric].title,
        metrics[metric].name[locale],
      );
      return `- ${name}${unit && ` (${unit})`}`;
    }),
  ].join("\n");
}
