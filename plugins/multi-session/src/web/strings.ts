/** The words of the board's button; the board's own are the UI package's. */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

const en = {
  waiting: (n: number) =>
    n === 1 ? "Session board: 1 session needs you" : `Session board: ${n} sessions need you`,
};
const zh: typeof en = {
  waiting: (n) => `会话看板：${n} 个会话待你处理`,
};
export const S = defineStrings({ zh, en });
