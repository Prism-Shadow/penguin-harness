/**
 * File summary card for a supplied assistant-text scope: the root conversation passes a
 * completed Task's aggregated assistant text, while nested conversations — which don't produce
 * task_stats — pass one settled assistant message to preserve their existing behavior. Extracts
 * inline-code paths heuristically via isFilePathLike, normalizes them to Workspace-relative
 * paths, confirms they actually exist (named-files.ts), and renders them as the UI package's
 * ChangesCard — an "N files" card whose rows open the Files panel, folded past 3 rows.
 *
 * Nothing renders while the answer is out or when no candidate exists. What is known when the
 * messages are shown stands in their first frame, and is asked again behind it on a later visit;
 * what comes after that takes its place once the card is off the screen, so the text around it
 * never moves under the reader. A Task that ends on the screen shows its card at once. The
 * card intentionally does not claim these files were changed: opaque exec_command shells provide
 * no reliable structured edit signal, so this is only an aggregated view of text references that
 * are currently openable.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemHint,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesTitle,
} from "@prismshadow/penguin-kit";
import { FileIcon, FilesIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";
import { filesNamedIn, type NamedFiles } from "./named-files";
import { readRowDisclosure, useSessionUiContext, writeRowDisclosure } from "./session-ui-state";

/** Runs `then` once the element is off the screen: at once when it is. Returns how to give up. */
function whenOffScreen(el: Element | null, then: () => void): () => void {
  if (el === null || typeof IntersectionObserver === "undefined") {
    then();
    return () => {};
  }
  const observer = new IntersectionObserver((entries) => {
    if (entries.at(-1)!.isIntersecting) return;
    observer.disconnect();
    then();
  });
  observer.observe(el);
  return () => observer.disconnect();
}

export function MessageFilesCard({
  text,
  workspace,
  files,
  onOpenFile,
  persistKey,
}: {
  /** Raw Markdown from the assistant scope being summarized (a root Task or one nested message). */
  text: string;
  /** Absolute Workspace path of the current Session (used to normalize absolute paths found in the text). */
  workspace: string | null;
  /** Which of the conversation's files exist, kept with the Session. */
  files: NamedFiles;
  onOpenFile: (path: string) => void;
  persistKey?: string;
}) {
  const uiCtx = useSessionUiContext();
  const [initialExpanded] = useState(() => readRowDisclosure(uiCtx, persistKey) ?? false);
  const [expanded, setExpanded] = useState(initialExpanded);
  const named = useMemo(() => filesNamedIn(text, workspace), [text, workspace]);
  /** The rows. */
  const [shown, setShown] = useState(() => ({ named, existing: files.existing(named) }));
  if (shown.named !== named) setShown({ named, existing: files.existing(named) });
  const shownRef = useRef(shown.existing);
  shownRef.current = shown.existing;
  /** The card came with the conversation, and not with a Task that ended while it was shown. */
  const [opening] = useState(() => !files.shown);
  const placeRef = useRef<HTMLDivElement>(null);
  // Rows are rendered ahead of the page's reveal: what became known since is in its first frame.
  useLayoutEffect(() => {
    setShown((now) => ({ ...now, existing: files.existing(now.named) }));
  }, [files]);
  useEffect(() => {
    if (named.length === 0) return;
    let left = false;
    let giveUp = () => {};
    const stands = opening || files.unknown(named).length === 0;
    void files.ask(named).then(() => {
      const existing = files.existing(named);
      if (left || named.every((p) => shownRef.current.has(p) === existing.has(p))) return;
      const show = () => setShown({ named, existing });
      if (stands && files.shown) giveUp = whenOffScreen(placeRef.current, show);
      else show();
    });
    return () => {
      left = true;
      giveUp();
    };
  }, [named, files, opening]);

  const paths = named.filter((p) => shown.existing.has(p));
  if (named.length === 0) return null;

  // Each row shows its full path as its tooltip (the row itself may truncate it), and says in
  // words that a click previews it — no card-level action: every row already has its own.
  return (
    <div ref={placeRef}>
      {paths.length > 0 && (
        <Changes className="my-3">
          <ChangesHeader>
            <FilesIcon />
            <ChangesTitle>{S.chat.filesInMessage(paths.length)}</ChangesTitle>
          </ChangesHeader>
          <ChangesList
            foldAt={3}
            defaultOpen={initialExpanded}
            onClickCapture={(e) => {
              if ((e.target as Element | null)?.closest('[data-slot="changes-toggle"]')) {
                const next = !expanded;
                setExpanded(next);
                writeRowDisclosure(uiCtx, persistKey, next);
              }
            }}
          >
            {paths.map((path) => (
              <ChangesItem
                key={path}
                data-file-path={path}
                // kit-native: ChangesItem's documented render for a row that opens its file
                render={<button type="button" onClick={() => onOpenFile(path)} />}
              >
                <ChangesItemIcon>
                  <FileIcon />
                </ChangesItemIcon>
                <ChangesPath path={path} />
                <ChangesItemHint>{S.chat.openPreview}</ChangesItemHint>
              </ChangesItem>
            ))}
          </ChangesList>
        </Changes>
      )}
    </div>
  );
}
