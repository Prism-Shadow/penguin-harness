// What a new deck starts as: an empty page, one of the layouts, or the sample.
import { S, locale } from "./strings.js";
import { parseDeck } from "./sync.js";
import type { DeckDoc } from "./types.js";

export const blankDeck = (title: string): DeckDoc => ({
  format: "bento/slides",
  version: 1,
  title,
  size: { width: 1280, height: 720 },
  theme: {
    background: "#FFFFFF",
    color: "#141310",
    accent: "#E8442E",
    fontFamily: "system-ui, sans-serif",
  },
  slides: [
    {
      id: "s1",
      background: "#FFFFFF",
      transition: "none",
      notes: "",
      elements: [
        {
          id: "title",
          type: "text",
          role: "title",
          x: 96,
          y: 260,
          w: 1088,
          h: 160,
          rotation: 0,
          opacity: 1,
          html: title.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
          fontSize: 72,
          fontFamily: "system-ui, sans-serif",
          fontWeight: 800,
          color: "#141310",
          align: "left",
          valign: "top",
          lineHeight: 1.1,
        },
      ],
    },
  ],
});

/** The words of the sample in Chinese; the file itself is in English. */
const sampleInChinese = {
  title: "用四页了解 PenguinHarness",
  notes: [
    "读出标题，给观众一点时间思考。",
    "用三句话概括 Agent 能做什么。",
    "图中是示例分数，可以请 Agent 换成自己的数据。",
    "最后介绍上手的三个步骤。",
  ],
  slides: [
    { headline: "越用越懂你工作的 Agent" },
    {
      headline: "它能做什么",
      "card-1-title": "动手执行",
      "card-1-body": "在你的工作区里，使用你选择的工具、技能和沙盒完成任务。",
      "card-2-title": "记住经验",
      "card-2-body": "在 Agent 状态中保留技能、记忆和应用，下次继续用。",
      "card-3-title": "积累改进",
      "card-3-body": "在基准测试上验证每次调整，只保留得分更高的改动。",
    },
    { headline: "每轮改进的得分" },
  ] as Record<string, string>[],
  axis: ["第 0 轮", "第 1 轮", "第 2 轮", "第 3 轮"],
  series: "示例得分",
  steps: [
    "开始使用",
    "<b>1.</b> 安装桌面应用或命令行工具。",
    "<b>2.</b> 添加模型，开始一次对话。",
    "<b>3.</b> 从插件市场安装你需要的工具。",
  ],
};

let sample: Promise<DeckDoc> | undefined;
export const sampleDeck = () =>
  (sample ??= fetch("sample.bento.json")
    .then((response) => {
      if (!response.ok) throw new Error(S.sampleFailed);
      return response.text();
    })
    .then((text) => {
      const doc = parseDeck(text);
      if (locale !== "zh") return doc;
      const zh = sampleInChinese;
      doc.title = zh.title;
      for (const [index, slide] of doc.slides.entries()) {
        slide.notes = zh.notes[index] ?? "";
        const texts = (slide.elements ?? []).filter((element) => element.type === "text");
        for (const element of slide.elements ?? []) {
          const words = zh.slides[index]?.[element.id];
          if (words) element.html = words;
          if (element.type !== "chart") continue;
          const option = element["option"] as {
            xAxis: { data: string[] };
            series: { name: string }[];
          };
          option.xAxis.data = zh.axis;
          option.series[0]!.name = zh.series;
        }
        if (index === 3) for (const [at, element] of texts.entries()) element.html = zh.steps[at]!;
      }
      return doc;
    })
    .catch((error: unknown) => {
      sample = undefined;
      throw error;
    }));
