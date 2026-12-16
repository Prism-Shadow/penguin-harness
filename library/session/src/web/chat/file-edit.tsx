/** An editing tool's call drawn as the change it makes, in place of its raw arguments. */
import { DiffViewer, languageForFileName } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";

interface EditArguments {
  file_path: string;
  old_string?: unknown;
  new_string?: unknown;
  content?: unknown;
}

function editArguments(name: string, argsJson: string): EditArguments | null {
  if (name !== "edit_file" && name !== "write_file") return null;
  try {
    const args = JSON.parse(argsJson) as Partial<EditArguments> | null;
    return typeof args?.file_path === "string" ? (args as EditArguments) : null;
  } catch {
    return null;
  }
}

/** What an edit waiting for approval would change; null for any other call. */
export function pendingEdit(name: string, argsJson: string, shownPath: string) {
  const args = editArguments(name, argsJson);
  const { old_string: before, new_string: after } = args ?? {};
  if (args === null || typeof before !== "string" || typeof after !== "string") return null;
  return (
    <div className="mb-2">
      {args.file_path !== shownPath && (
        <p className="mb-1 break-all font-mono text-xs text-fg-muted">{args.file_path}</p>
      )}
      <DiffViewer
        wrap
        excerpt
        before={before}
        after={after}
        language={languageForFileName(args.file_path)}
        gapLabel={S.changes.hidden}
        label={args.file_path}
        className="max-h-72 overflow-y-auto"
      />
    </div>
  );
}

/** What a finished edit changed, from the diff the tool reported; null when there is none. */
export function finishedEdit(item: ToolCallItem) {
  if (item.outputStatus !== "completed" || item.elidedCall || item.elidedOutput) return null;
  const args = editArguments(item.name, item.argumentsText);
  if (args === null) return null;
  const at = item.output.search(/^@@ /m);
  const created = item.output.startsWith("Created ") && typeof args.content === "string";
  if (at < 0 && !created) return null;
  return (
    <div className="anim-fade border-t border-line-muted">
      <DiffViewer
        bare
        wrap
        {...(created
          ? { before: "", after: args.content as string }
          : { patch: item.output.slice(at) })}
        language={languageForFileName(args.file_path)}
        gapLabel={S.changes.hidden}
        label={args.file_path}
      />
    </div>
  );
}
