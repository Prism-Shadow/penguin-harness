/**
 * What the search finds on this page beyond the rows of settings-search.ts. A row with the id of
 * one there takes its place (another name, more words, another anchor).
 */
import type { SearchRow } from "../../settings-search";
import { en, zh } from "./strings";

export const ROWS: readonly SearchRow[] = [
  {
    id: "activity-display",
    category: "general",
    label: { zh: zh.process, en: en.process },
    // Its name before, for someone who knows it by that, and the three choices.
    also: [
      "思考显示方式",
      "Reasoning display",
      "思考",
      "reasoning",
      "thinking",
      "紧凑",
      "标准",
      "展开",
      "compact",
      "standard",
      "expanded",
      "steps",
      "步骤",
      "工具调用",
    ],
  },
  {
    id: "send-mode",
    category: "general",
    label: (d) => d.chat.steerModeLabel,
    also: [
      ...["引导", "追加", "排队", "打断", "运行中"],
      ...["steer", "follow-up", "queue", "interrupt", "mid-run"],
    ],
  },
  {
    id: "upload-original",
    category: "general",
    label: (d) => d.chat.uploadOriginal,
    also: ["原图", "图片", "压缩", "画质", "original", "images", "photos", "compress", "quality"],
  },
];
