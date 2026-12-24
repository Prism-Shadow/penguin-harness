/**
 * What the search finds on this page beyond the rows of settings-search.ts. A row with the id of
 * one there takes its place (another name, more words, another anchor).
 */
import type { SearchRow } from "../../settings-search";

export const ROWS: readonly SearchRow[] = [
  {
    id: "customize",
    category: "appearance",
    label: (d) => d.settings.customize.title,
    also: [
      ...["自定义", "主题", "颜色", "圆角", "间距", "导入主题"],
      ...["custom theme", "import theme", "colors", "spacing"],
    ],
  },
  { id: "latin-font", category: "appearance", label: (d) => d.settings.fontLatin },
  { id: "cjk-font", category: "appearance", label: (d) => d.settings.fontCjk },
  {
    id: "theme-packs",
    category: "appearance",
    label: (d) => d.settings.themePacks.title,
    also: ["主题包", "theme pack"],
  },
];
