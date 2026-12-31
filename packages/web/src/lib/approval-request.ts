/**
 * What a waiting tool call will do, as the UI package's `ApprovalBlock` shows it: core reads the
 * call and makes every character of it visible (`readToolRequest`); this gives the parts words.
 */
import { readToolRequest, visibleText } from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import type { ApprovalRequest } from "@prismshadow/penguin-ui";
import { S } from "./strings";

/** What to say about a path that leads outside the workspace, or may. */
export function outsideWarnings(outside: OutsidePath | undefined): string[] {
  if (outside === undefined) return [];
  const path = visibleText(outside.path);
  if (outside.unchecked) return [S.chat.approvalUnchecked(path, outside.moved === true)];
  return [outside.moved ? S.chat.approvalMoved(path) : S.chat.approvalOutside(path)];
}

/** The call of `tool` as sent, and where the server says its path leads. */
export function shownRequest(
  tool: string,
  argsJson: string,
  outside?: OutsidePath,
): Pick<ApprovalRequest, "fields" | "said" | "warnings"> {
  const { fields, said, repeated, hidden } = readToolRequest(tool, argsJson);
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
    warnings: [
      ...outsideWarnings(outside),
      ...(repeated.length > 0 ? [S.chat.approvalRepeated(repeated.join(", "))] : []),
      ...(hidden > 0 ? [S.chat.approvalHidden(hidden)] : []),
    ],
  };
}
