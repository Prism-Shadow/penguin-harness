/**
 * The apps of the home page that an Agent can rebuild: what each is called, in the prompt and on
 * the visitor's App Center, and the name of its package there.
 */
export const RECREATABLE = {
  "night-racer": { zh: "夜间赛车", en: "Night racer", app: "night-racer" },
  raffle: { zh: "年会抽奖", en: "Holiday raffle", app: "holiday-raffle" },
  orders: { zh: "测试报告", en: "Test report", app: "test-report" },
  plates: { zh: "车牌识别", en: "Plate reader", app: "plate-reader" },
  wiki: { zh: "公司文档", en: "Company docs", app: "company-docs" },
  approval: { zh: "采购审批", en: "Purchase approvals", app: "purchase-approvals" },
} as const;
export type RecreatableId = keyof typeof RECREATABLE;

/** Where its files are served below the site's base (scripts/recreate-plugin.ts). */
export const recreatePath = (id: RecreatableId) => `recreate/${id}/`;
