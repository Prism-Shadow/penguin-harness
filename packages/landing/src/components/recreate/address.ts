/**
 * The apps of the home page that an Agent can rebuild: what each is called, in the prompt and on
 * the visitor's App Center, and the name of its package there.
 */
export const RECREATABLE = {
  "night-racer": { name: "Night racer", app: "night-racer" },
  raffle: { name: "Holiday raffle", app: "holiday-raffle" },
  orders: { name: "Test report", app: "test-report" },
  plates: { name: "Plate reader", app: "plate-reader" },
  wiki: { name: "Company docs", app: "company-docs" },
  approval: { name: "Purchase approvals", app: "purchase-approvals" },
} as const;
export type RecreatableId = keyof typeof RECREATABLE;

/** Where its files are served below the site's base (scripts/recreate-plugin.ts). */
export const recreatePath = (id: RecreatableId) => `recreate/${id}/`;
