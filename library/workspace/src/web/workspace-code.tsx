/**
 * Makes the file names in the Markdown below open their file: inline code naming a file of the
 * Workspace (`src/app.ts`, `src/app.ts:42`) is a capsule that opens it in the Files panel. Code
 * that only looks like a path stays plain: the file has to be there.
 *
 * A reply often shortens a path to its last parts, so a name that is not found from the
 * Workspace's root is looked for among `known`, the files the Session changed.
 */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { Components } from "react-markdown";
import { FileCapsule, MdExtensionsProvider } from "@prismshadow/penguin-ui";
import type { LineRange, MdExtensions } from "@prismshadow/penguin-ui";
import {
  isFilePathLike,
  S,
  splitFileLines,
  toWorkspaceRelative,
  workspaceFilePath,
} from "@prismshadow/penguin-web/internal";

export interface WorkspaceCodeValue {
  workspace: string | null;
  /** The files among `paths` that are there. */
  statFiles: (paths: string[]) => Promise<ReadonlySet<string>>;
  onOpenFile: (path: string, lines?: LineRange) => void;
  known: readonly string[];
}

const WorkspaceCodeContext = createContext<WorkspaceCodeValue | null>(null);

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hProperties?: Record<string, string> };
}

/** Marks the inline code that looks like a path, but not in a link: that opens its own target. */
function markFileCode(node: MdNode): void {
  for (const child of node.children ?? []) {
    if (child.type === "link" || child.type === "linkReference") continue;
    if (child.type === "inlineCode" && isFilePathLike(splitFileLines(child.value ?? "").path)) {
      child.data = { hProperties: { dataFile: "" } };
    } else markFileCode(child);
  }
}

const Code: Components["code"] = ({ node, ...props }) => {
  const inWorkspace = useContext(WorkspaceCodeContext) !== null;
  const code = <code {...props} />;
  const marked = node?.properties["dataFile"] !== undefined;
  return inWorkspace && marked && typeof props.children === "string" ? (
    <FileCode text={props.children}>{code}</FileCode>
  ) : (
    code
  );
};

const EXTENSIONS: MdExtensions = { plugins: [() => markFileCode], components: { code: Code } };

function useWorkspaceFile(mentioned: string): string | null {
  const { workspace, statFiles, known } = useContext(WorkspaceCodeContext)!;
  const [file, setFile] = useState<string | null>(null);
  const path = toWorkspaceRelative(mentioned, workspace);
  useEffect(() => {
    setFile(null);
    if (path === null) return;
    let alive = true;
    const longer = known.filter((k) => k.endsWith(`/${path}`));
    const candidates = longer.length === 1 ? [path, longer[0]!] : [path];
    statFiles(candidates).then(
      (there) => alive && setFile(candidates.find((c) => there.has(c)) ?? null),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [path, known, statFiles]);
  return file;
}

function FileCode({ text, children }: { text: string; children: ReactElement }) {
  const { workspace, onOpenFile } = useContext(WorkspaceCodeContext)!;
  const { path, lines } = splitFileLines(text);
  const file = useWorkspaceFile(path);
  if (file === null) return children;
  const place = text.slice(path.length);
  return (
    <FileCapsule
      path={file}
      hint={workspaceFilePath(workspace, file)}
      label={S.company.pathCapsule.open(file + place)}
      onClick={() => onOpenFile(file, lines)}
    >
      {file.slice(file.lastIndexOf("/") + 1)}
      {place}
    </FileCapsule>
  );
}

const NONE: readonly string[] = [];

export function WorkspaceCodeProvider({
  workspace,
  statFiles,
  onOpenFile,
  known = NONE,
  children,
}: Partial<WorkspaceCodeValue> & { children: ReactNode }) {
  const value = useMemo(
    () =>
      statFiles && onOpenFile
        ? { workspace: workspace ?? null, statFiles, onOpenFile, known }
        : null,
    [workspace, statFiles, onOpenFile, known],
  );
  return (
    <WorkspaceCodeContext.Provider value={value}>
      <MdExtensionsProvider extensions={EXTENSIONS}>{children}</MdExtensionsProvider>
    </WorkspaceCodeContext.Provider>
  );
}
