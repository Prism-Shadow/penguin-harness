/**
 * The workbenches of the cases (src/cases/<id>), each a folder that is complete by itself: the same
 * files are served for an Agent to build after (`/recreate/<id>/`). Here they are fetched one at a
 * time, when they are to be shown.
 */
import type { ComponentType } from "react";

/** In the order of the page. */
export const CASES = ["raffle", "orders", "plates", "wiki", "approval"] as const;
export type CaseId = (typeof CASES)[number];

/** What a workbench is told; each folder declares it again for itself. */
export interface CaseProps {
  lang: "zh" | "en";
  dark: boolean;
  /** On the screen: without it nothing runs. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  /** The address of a file in its `assets/`. */
  asset: (name: string) => string;
  onUse?: () => void;
}

type Load = () => Promise<ComponentType<CaseProps>>;
const load =
  (code: () => Promise<{ App: ComponentType<CaseProps> }>, style: () => Promise<unknown>): Load =>
  async () =>
    (await Promise.all([code(), style()]))[0].App;

export const LOAD: Record<CaseId, Load> = {
  raffle: load(
    () => import("../../cases/raffle/app"),
    () => import("../../cases/raffle/app.css"),
  ),
  orders: load(
    () => import("../../cases/orders/app"),
    () => import("../../cases/orders/app.css"),
  ),
  plates: load(
    () => import("../../cases/plates/app"),
    () => import("../../cases/plates/app.css"),
  ),
  wiki: load(
    () => import("../../cases/wiki/app"),
    () => import("../../cases/wiki/app.css"),
  ),
  approval: load(
    () => import("../../cases/approval/app"),
    () => import("../../cases/approval/app.css"),
  ),
};

const assets = import.meta.glob<string>("../../cases/*/assets/*", {
  eager: true,
  query: "?url",
  import: "default",
});
export const assetOf = (id: CaseId) => (name: string) =>
  assets[`../../cases/${id}/assets/${name}`] ?? "";
