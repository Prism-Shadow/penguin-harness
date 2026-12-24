/**
 * What the search finds on this page beyond the rows of settings-search.ts. A row with the id of
 * one there takes its place (another name, more words, another anchor). The names these rows had
 * before are among their words.
 */
import type { SearchRow } from "../../settings-search";
import { TEXTS } from "./strings";

export const ROWS: readonly SearchRow[] = [
  {
    id: "company",
    category: "account",
    label: {
      zh: `公司模式：${TEXTS.zh.company.everyone}`,
      en: `Company mode: ${TEXTS.en.company.everyone}`,
    },
    also: ["公司", "组织", "company", "organization", "启用公司模式", "Enable company mode"],
    when: (c) => c.viewer.isAdmin,
  },
  {
    id: "company-mode",
    category: "account",
    label: {
      zh: `公司模式：${TEXTS.zh.company.mine}`,
      en: `Company mode: ${TEXTS.en.company.mine}`,
    },
    also: ["公司", "组织", "company", "organization"],
    when: (c) => c.companyMode === true,
  },
];
