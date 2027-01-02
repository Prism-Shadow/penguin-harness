/**
 * What a waiting tool call will do, as the UI package's `ApprovalBlock` shows it: core reads the
 * call and makes every character of it visible (`readToolRequest`); this gives the parts words.
 */
import { readToolRequest } from "@prismshadow/penguin-core/interfaces";
import type { ApprovalRequest } from "@prismshadow/penguin-ui";
import { S } from "./strings";

/** The call of `tool` as sent. */
export function shownRequest(
  tool: string,
  argsJson: string,
): Pick<ApprovalRequest, "fields" | "said" | "warnings"> {
  const { fields, said, hidden } = readToolRequest(tool, argsJson);
  return {
    fields:
      fields.length === 0
        ? [{ label: S.chat.approvalNoArguments, lines: [] }]
        : fields.map(({ name, lines, code }) => ({
            label: name ?? S.chat.approvalRaw,
            lines:
              lines.length === 1 && lines[0]!.length === 0
                ? [[{ mark: S.chat.approvalEmpty, hidden: false }]]
                : lines,
            code,
          })),
    ...(said !== null ? { said: { label: S.chat.approvalSaid, lines: said } } : {}),
    warnings: hidden > 0 ? [S.chat.approvalHidden(hidden)] : [],
  };
}
