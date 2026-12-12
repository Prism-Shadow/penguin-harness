import type { CodemodeFilePlanPreview } from "@prismshadow/amsp";
import { ApprovalBlock, DiffViewer } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type { StreamRenderContext } from "./message-stream";

function parsePreview(args: string): CodemodeFilePlanPreview | null {
  try {
    const value = JSON.parse(args) as CodemodeFilePlanPreview | null;
    if (
      !Array.isArray(value?.changes) ||
      value.changes.length === 0 ||
      !value.changes.every(
        (change) =>
          change &&
          typeof change.path === "string" &&
          typeof change.diff === "string" &&
          (change.action === "create" || change.action === "edit") &&
          (change.newline === undefined ||
            change.newline === "added" ||
            change.newline === "removed"),
      )
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export function CodemodeFileApproval({
  args,
  callId,
  ctx,
}: {
  args: string;
  callId: string;
  ctx: StreamRenderContext;
}) {
  const preview = parsePreview(args);
  if (!preview) return null;
  return (
    <ApprovalBlock
      name={S.chat.codemodeFileChanges}
      preview={S.chat.codemodeFileCount(preview.changes.length)}
      labels={{ allow: S.chat.codemodeApplyChanges, deny: S.chat.deny }}
      onDecide={(decision) => ctx.onApprove(callId, decision, ctx.origin)}
      details={
        <div className="mb-2 max-h-72 overflow-auto">
          {preview.changes.map(({ path, action, diff, newline }) => (
            <section key={path} className="border-t border-line-muted py-2">
              <div className="mb-1 flex items-baseline gap-2 text-xs">
                <span className="shrink-0 text-fg-muted">
                  {action === "create" ? S.chat.codemodeCreateFile : S.chat.codemodeEditFile}
                </span>
                <bdi className="min-w-0 break-all text-fg">{path}</bdi>
              </div>
              {diff && <DiffViewer patch={diff} label={path} highlight={false} wrap />}
              {newline && (
                <p className="text-xs text-fg-muted">
                  {newline === "added"
                    ? S.chat.codemodeNewlineAdded
                    : S.chat.codemodeNewlineRemoved}
                </p>
              )}
            </section>
          ))}
        </div>
      }
    />
  );
}
