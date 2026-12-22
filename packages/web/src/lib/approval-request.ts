/**
 * What a waiting tool call will do, as the UI package's `ApprovalBlock` shows it: core reads the
 * call the way its tools do and makes every character of it visible (`readToolRequest`,
 * `visibleLines`); this gives the parts their words.
 *
 * Every argument is there and whole. A command, and any text of several lines or a long one,
 * stands in a box of its own; the rest beside its name.
 */
import {
  hiddenCount,
  readToolRequest,
  visibleLines,
  visibleText,
} from "@prismshadow/penguin-core/interfaces";
import type { OutsidePath } from "@prismshadow/penguin-core/interfaces";
import type { ApprovalField, ApprovalRequest } from "@prismshadow/penguin-ui";
import { S } from "./strings";

/** From here on a text of one line gets a box: beside its name it would wrap over several rows. */
const LONG_TEXT = 80;

/** The parts of the approval block that show the call itself. */
export type ShownRequest = Pick<ApprovalRequest, "fields" | "noFields" | "said" | "hidden">;

/** The call of `tool` as sent, with the paths the server says lead outside the workspace. */
export function shownRequest(
  tool: string,
  argsJson: string,
  outside: readonly OutsidePath[] = [],
): ShownRequest {
  const request = readToolRequest(tool, argsJson);
  const fields: ApprovalField[] =
    request.raw !== null
      ? [{ label: S.chat.approvalRaw, lines: visibleLines(request.raw), boxed: true }]
      : request.fields.map(({ name, kind, value }) => {
          const lines = visibleLines(value);
          const leads = outside.find((o) => o.argument === name);
          return {
            label: visibleText(name),
            lines,
            boxed:
              kind === "command" ||
              lines.length > 1 ||
              (kind !== "path" && value.length > LONG_TEXT),
            code: kind === "command" || kind === "path",
            empty: S.chat.approvalEmpty,
            ...(leads !== undefined
              ? { note: S.chat.approvalOutside(visibleText(leads.path)) }
              : {}),
          };
        });
  const said = request.said?.trim() ? visibleLines(request.said.trim()) : null;
  let hidden = said === null ? 0 : hiddenCount(said);
  for (const { name } of request.fields) hidden += hiddenCount(visibleLines(name));
  for (const field of fields) hidden += hiddenCount(field.lines);
  return {
    fields,
    noFields: S.chat.approvalNoArguments,
    ...(said !== null ? { said: { label: S.chat.approvalSaid, lines: said } } : {}),
    ...(hidden > 0 ? { hidden: S.chat.approvalHidden(hidden) } : {}),
  };
}
