/**
 * A change laid out for a decision: why it is asked for, the facts that decide it (what runs
 * when, what it can touch), and every file it adds, changes or takes out, whole. It is what
 * stands above an Accept and a Decline, so it never shortens a file and never folds one away: a
 * new file shows as code, a changed one as a diff, and a removed one as the lines that go.
 *
 * Files come before and after; one that stays the same is named and not shown. The caller owns
 * the words, the buttons and the scroll container.
 */
import type { ReactNode } from "react";
import { CodeSurface } from "../code-block/code-block";
import { languageForFileName } from "../code-block/code-languages";
import { DiffViewer } from "../diff-viewer/diff-viewer";
import { Pill } from "../../feedback/pill/pill";
import type { ToneName } from "../../../tokens";

/** One file of the change; `before` is missing for a new file, `after` for a removed one. */
export interface ReviewedFile {
  path: string;
  before?: string;
  after?: string;
}

export interface ChangeReviewLabels {
  added: string;
  changed: string;
  removed: string;
  /** Before the names of the files that stay as they are. */
  unchanged: string;
}

export interface ChangeReviewProps {
  /** Why the change is asked for, in its author's words. */
  reason?: ReactNode;
  /** What decides it, one line each. */
  facts?: readonly { label: string; value: ReactNode }[];
  files?: readonly ReviewedFile[];
  labels: ChangeReviewLabels;
  className?: string;
}

type FileState = "added" | "changed" | "removed";
const TONE: Record<FileState, ToneName> = {
  added: "success",
  changed: "attention",
  removed: "danger",
};
const stateOf = (file: ReviewedFile): FileState | null =>
  file.before === file.after
    ? null
    : file.before === undefined
      ? "added"
      : file.after === undefined
        ? "removed"
        : "changed";

export function ChangeReview({
  reason,
  facts = [],
  files = [],
  labels,
  className = "",
}: ChangeReviewProps) {
  const same = files.filter((file) => stateOf(file) === null);
  return (
    <div className={`min-w-0 space-y-4 ${className}`}>
      {reason && <p className="whitespace-pre-wrap break-words text-sm text-fg">{reason}</p>}
      {facts.length > 0 && (
        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          {facts.map(({ label, value }) => (
            <div key={label} className="contents">
              <dt className="text-fg-subtle">{label}</dt>
              <dd className="mb-1 min-w-0 break-words text-fg sm:mb-0">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {files.map((file) => {
        const state = stateOf(file);
        if (state === null) return null;
        const language = languageForFileName(file.path);
        return (
          <section key={file.path} aria-label={file.path} className="min-w-0 space-y-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="min-w-0 truncate font-mono text-xs font-semibold text-fg">
                {file.path}
              </h3>
              <Pill tone={TONE[state]}>{labels[state]}</Pill>
            </div>
            <div
              data-clip-surface=""
              className="rounded-md border border-line text-xs leading-relaxed"
            >
              {state === "added" ? (
                <CodeSurface language={language} code={file.after ?? ""} lineNumbers wrap />
              ) : (
                <DiffViewer
                  before={file.before ?? ""}
                  after={file.after ?? ""}
                  language={language}
                  label={file.path}
                  context={1000}
                  wrap
                />
              )}
            </div>
          </section>
        );
      })}
      {same.length > 0 && (
        <p className="break-words text-xs text-fg-muted">
          {labels.unchanged}{" "}
          <span className="font-mono">{same.map((file) => file.path).join(", ")}</span>
        </p>
      )}
    </div>
  );
}
