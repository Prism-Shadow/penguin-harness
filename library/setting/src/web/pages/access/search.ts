/**
 * What the search finds on this page beyond the rows of settings-search.ts. A row with the id of
 * one there takes its place (another name, more words, another anchor). The sandbox's own fields
 * and the browser's rows are found by what they declare themselves (settings-search-index.ts).
 */
import type { SearchRow } from "../../settings-search";
import { en, zh } from "./strings";

export const ROWS: readonly SearchRow[] = [
  {
    id: "access-permissions",
    category: "access",
    label: { zh: zh.title, en: en.title },
    also: [
      ...Object.values(zh.may),
      ...Object.values(en.may),
      "权限",
      "文件",
      "读写",
      "上网",
      "命令",
      "permission",
      "permissions",
      "files",
      "online",
      "command",
    ],
  },
  {
    id: "access-level",
    category: "access",
    label: { zh: zh.level, en: en.level },
    also: [
      "完全访问",
      "每次询问",
      "仅工作区可写",
      "只读",
      "审批",
      "沙箱",
      "沙盒",
      "full access",
      "always ask",
      "workspace write",
      "read only",
      "approval",
      "sandbox",
    ],
  },
];
