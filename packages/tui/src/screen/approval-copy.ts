import { sanitizeSingleLine } from "./sanitize.js";
import type { ScreenLocale } from "./types.js";

/** Bilingual copy for the inline approval panel. */
export interface ApprovalCopy {
  readonly locale: ScreenLocale;
  readonly promptTitle: (toolName: string) => string;
  readonly requestingSubagent: (origin: string) => string;
  readonly policyReason: (rule: string) => string;
  readonly modelExplanation: (text: string) => string;
  readonly commandLabel: string;
  readonly allowLabel: string;
  readonly denyLabel: string;
  readonly decisionHints: string;
  readonly pageStatus: (startLine: number, endLine: number, totalLines: number) => string;
}

const EN_APPROVAL_COPY: ApprovalCopy = {
  locale: "en",
  promptTitle: (toolName) => {
    const clean = sanitizeSingleLine(toolName);
    switch (clean) {
      case "exec_command":
        return "Run this command?";
      case "input_command":
        return "Send input to command?";
      case "edit_file":
        return "Edit this file?";
      case "write_file":
        return "Write this file?";
      case "read_file":
        return "Read this file?";
      case "run_subagent":
        return "Run subagent?";
      case "input_subagent":
        return "Send input to subagent?";
      case "":
        return "Allow this action?";
      default:
        return `Allow ${clean}?`;
    }
  },
  requestingSubagent: (origin) => `Subagent: ${origin}`,
  policyReason: (rule) => (rule ? `Policy rule: ${rule}` : "Policy rule requires approval"),
  modelExplanation: (text) => `Model explanation: ${text}`,
  commandLabel: "Command:",
  allowLabel: "Allow",
  denyLabel: "Deny",
  decisionHints: "Up/Down choose  Enter confirm  y allow  n/Esc deny",
  pageStatus: (start, end, total) => `Lines ${start}-${end}/${total}  PgUp/PgDn`,
};

const ZH_APPROVAL_COPY: ApprovalCopy = {
  locale: "zh",
  promptTitle: (toolName) => {
    const clean = sanitizeSingleLine(toolName);
    switch (clean) {
      case "exec_command":
        return "运行此命令？";
      case "input_command":
        return "向命令发送输入？";
      case "edit_file":
        return "编辑此文件？";
      case "write_file":
        return "写入此文件？";
      case "read_file":
        return "读取此文件？";
      case "run_subagent":
        return "启动子 Agent？";
      case "input_subagent":
        return "向子 Agent 发送消息？";
      case "":
        return "允许此操作？";
      default:
        return `允许调用 ${clean}？`;
    }
  },
  requestingSubagent: (origin) => `子 Agent：${origin}`,
  policyReason: (rule) => (rule ? `命令策略规则：${rule}` : "命令策略规则要求确认"),
  modelExplanation: (text) => `模型说明：${text}`,
  commandLabel: "命令：",
  allowLabel: "允许",
  denyLabel: "拒绝",
  decisionHints: "上下选择  Enter 确认  y 允许  n/Esc 拒绝",
  pageStatus: (start, end, total) => `第 ${start}-${end}/${total} 行  PgUp/PgDn`,
};

/** Resolve localized inline-approval copy for `locale`. */
export function getApprovalCopy(locale: ScreenLocale): ApprovalCopy {
  return locale === "zh" ? ZH_APPROVAL_COPY : EN_APPROVAL_COPY;
}
