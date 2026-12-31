import { S, zh } from "../../lib/strings";
import rows from "./rounds.json";

// Recorded in penguin-harness-chatbot-rsi, revision 1136b8b.
// Retained scores come from report/trajectory_full.json, candidate counts from
// results/results.tsv. The original numbering skips R02. Never interpolate a task.
export const rounds = rows;
export const last = rows.length - 1;
export const r22 = rows.findIndex((r) => r.id === "R22");
export type Round = (typeof rows)[number];
export const txt = (cn: string, en: string) => (S === zh ? cn : en);
export const names = () => [
  txt("开发集", "Dev"),
  txt("验证集", "Validation"),
  txt("测试集", "Test"),
];
export const colors = ["var(--blue)", "var(--validation)", "var(--test)"];
export const totals = { passes: [240, 96, 96], points: [388, 149, 146], pairs: [60, 24, 24] };
export function role(lane: string) {
  return (
    {
      baseline: txt("初始版", "Baseline"),
      formatting: txt("格式与改写", "Formatting"),
      dialogue_state: txt("对话状态", "State"),
      answer_routing: txt("回复路由", "Routing"),
      knowledge: txt("常识问答", "Knowledge"),
      reasoning: txt("材料与计算", "Reasoning"),
      followup: txt("追问与承接", "Follow-up"),
    } as Record<string, string>
  )[lane]!;
}
export function verdict(r: Round) {
  return (
    {
      baseline: txt("初始版", "Baseline"),
      accepted: txt("保留", "Kept"),
      regression: txt("撤回", "Reverted"),
      invalid: txt("未提交", "No commit"),
    } as Record<string, string>
  )[r.decision]!;
}
export function delta(n: number) {
  return (n > 0 ? "+" : "") + n;
}
export function previous(i: number) {
  return rounds[Math.max(0, i - 1)]!;
}
export function percent(n: number) {
  return (Math.round(n * 10) / 10).toFixed(1) + "%";
}

export function Switch({
  items,
  value,
  select,
  label,
}: {
  items: string[];
  value: number;
  select: (i: number) => void;
  label: string;
}) {
  return (
    <div className="rs-options" role="group" aria-label={label}>
      {items.map((item, i) => (
        <button key={item} type="button" aria-pressed={i === value} onClick={() => select(i)}>
          {item}
        </button>
      ))}
    </div>
  );
}
