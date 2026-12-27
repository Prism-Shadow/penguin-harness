/**
 * The hot update, told as four numbered steps and the way back. Each names what it lights up in
 * the drawing (components/map/modules/hot-update.tsx). Read from packages/hmr/src/host.ts,
 * packages/core/src/kernel/upgrade.ts and packages/server/src/hmr/platform.ts.
 */
import type { Text } from "../../../../docs/map/src/types";

const t = (zh: string, en: string): Text => ({ zh, en });

export type UpdateBox = "requests" | "push" | "old" | "new" | "layer";
/** The arrows; `new>old` is the way back. */
export type UpdateLine =
  "requests>old" | "push>new" | "old>layer" | "layer>new" | "old>new" | "new>old";

export interface UpdateStep {
  id: string;
  title: Text;
  line: Text;
  boxes: readonly UpdateBox[];
  lines: readonly UpdateLine[];
  /** The arrow its number stands on. */
  on: UpdateLine;
}

export const UPDATE_STEPS: readonly UpdateStep[] = [
  {
    id: "push",
    title: t("推送新版本", "Push a new version"),
    line: t("服务端、CLI 和页面一起换", "Server, CLI and page together"),
    boxes: ["push", "new"],
    lines: ["push>new"],
    on: "push>new",
  },
  {
    id: "wait",
    title: t("新请求先等着", "New requests wait"),
    line: t("旧版本存好状态，停下", "The old version saves its state and stops"),
    boxes: ["requests", "old", "layer"],
    lines: ["requests>old", "old>layer"],
    on: "old>layer",
  },
  {
    id: "start",
    title: t("检查并启动新版本", "The new one is checked and started"),
    line: t("先查整棵模块树，再接上状态", "First its whole module tree"),
    boxes: ["requests", "layer", "new"],
    lines: ["requests>old", "layer>new"],
    on: "layer>new",
  },
  {
    id: "switch",
    title: t("切换过去", "Switch over"),
    line: t("等着的请求由新版本处理", "The waiting requests go to the new one"),
    boxes: ["requests", "new"],
    lines: ["old>new"],
    on: "old>new",
  },
];
/** The other way out. */
export const WAY_BACK: UpdateStep = {
  id: "back",
  title: t("新版本启动不了", "If it does not start"),
  line: t("旧版本接着用", "The old version goes on"),
  boxes: ["old"],
  lines: ["new>old"],
  on: "new>old",
};

export const updateStepOf = (id: string | null): UpdateStep | undefined =>
  [...UPDATE_STEPS, WAY_BACK].find((step) => step.id === id);
