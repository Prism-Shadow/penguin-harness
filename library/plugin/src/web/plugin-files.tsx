/** The Files tab of a plugin's detail: everything an install writes, as a tree beside a preview. */
import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FileIcon,
  Markdown,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Skeleton,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
  useHighlightedCode,
  useIsMobile,
} from "@prismshadow/penguin-kit";
import { FileXIcon, FolderOpenIcon } from "lucide-react";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import {
  type Failure,
  S,
  getPluginFiles,
  failureOf,
  failureWords,
} from "@prismshadow/penguin-web/internal";
import { ReaderControls, ReaderText, useReader } from "./plugin-reader";

/** One directory of the tree at the top: a Skill, the hooks, a workbench. */
interface FileGroup {
  id: string;
  label: string;
  /** The file that says what it is comes first, the rest by name. */
  paths: string[];
}

/** The response's keys in groups: the Skills in the plugin's order, the hooks, the workbenches. */
export function groupPluginFiles(
  paths: readonly string[],
  skillOrder: readonly string[],
  hooksLabel: string,
): FileGroup[] {
  const byId = new Map<string, string[]>();
  for (const path of [...paths].sort()) {
    const id = /^((?:skills|workbenches)\/[^/]+|hooks)\//.exec(path)?.[1];
    if (id !== undefined) byId.set(id, [...(byId.get(id) ?? []), path]);
  }
  const under = (kind: string) => [...byId.keys()].filter((id) => id.startsWith(kind));
  const skills = new Set([...skillOrder.map((name) => `skills/${name}`), ...under("skills/")]);
  return [...skills, "hooks", ...under("workbenches/")].flatMap((id) => {
    const own = byId.get(id);
    if (own === undefined) return [];
    const lead = `${id}/${id.startsWith("skills/") ? "SKILL.md" : "package.json"}`;
    return {
      id,
      label: id === "hooks" ? hooksLabel : id.replace(/^skills\//, ""),
      paths: [...own.filter((p) => p === lead), ...own.filter((p) => p !== lead)],
    };
  });
}

/** A directory or file of the tree: what nests under a directory. */
export interface TreeNode {
  path: string;
  name: string;
  kind: "dir" | "file";
  children: TreeNode[];
}

/**
 * The tree of `groups`: each group is a directory holding its own files, and a file's remaining
 * path segments nest under it — a skill's `reference/` is a directory of its own rather than a
 * slash inside a name. Order is the group's (SKILL.md leads, the rest by path), with a directory
 * appearing where its first file does.
 */
export function pluginTree(groups: readonly FileGroup[]): TreeNode[] {
  const roots: TreeNode[] = [];
  for (const group of groups) {
    const root: TreeNode = { path: group.id, name: group.label, kind: "dir", children: [] };
    roots.push(root);
    for (const path of group.paths) {
      const segments = path.slice(group.id.length + 1).split("/");
      let node = root;
      for (const [index, segment] of segments.entries()) {
        const childPath = `${node.path}/${segment}`;
        const leaf = index === segments.length - 1;
        let child = node.children.find((c) => c.path === childPath);
        if (child === undefined) {
          child = { path: childPath, name: segment, kind: leaf ? "file" : "dir", children: [] };
          node.children.push(child);
        }
        node = child;
      }
    }
  }
  return roots;
}

/** A file's highlighting language, from its name; one the highlighter does not know draws plain. */
function languageOf(name: string): string {
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  if (ext === "mjs" || ext === "cjs") return "javascript";
  if (ext === "mts" || ext === "cts") return "typescript";
  return ext;
}

/** A SKILL.md's body: the frontmatter the header already states, dropped. */
function withoutFrontmatter(text: string): string {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

/** Text that is not Markdown: the pane is its frame, the code fills it flat. */
function SourcePreview({ name, text }: { name: string; text: string }) {
  const lines = useHighlightedCode(text, languageOf(name));
  return (
    <CodeBlock className="min-h-full rounded-none border-0 bg-transparent">
      <CodeBlockActions className="absolute end-2 top-2">
        <CodeBlockCopyButton value={text} />
      </CodeBlockActions>
      <CodeBlockContent lineNumbers>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** Every directory under `nodes`. */
function allDirs(nodes: readonly TreeNode[]): string[] {
  return nodes.flatMap((n) => (n.kind === "dir" ? [n.path, ...allDirs(n.children)] : []));
}

/** The tree's items for `nodes`, each directory a branch. */
function treeItems(nodes: readonly TreeNode[]): ReactNode {
  return nodes.map((node) => (
    <TreeItem key={node.path} value={node.path} branch={node.kind === "dir"}>
      <TreeItemLabel title={node.path}>
        <FileIcon name={node.name} type={node.kind === "dir" ? "folder" : "file"} />
        <span className="truncate">{node.name}</span>
      </TreeItemLabel>
      {node.kind === "dir" && node.children.length > 0 && (
        <TreeGroup>{treeItems(node.children)}</TreeGroup>
      )}
    </TreeItem>
  ));
}

/**
 * The kit's file browser over what a library plugin installs, read from the library of the server
 * `machineId` names: the tree beside a preview (resizable on a wide screen, stacked on a phone).
 * The preview's bar names the file as a path; a Markdown file reads with its outline and find
 * there, and SKILL.md shows its body without the frontmatter the header already states. Anything
 * else is source, with a copy button.
 */
export function PluginFiles({
  plugin,
  machineId,
  visited,
}: {
  plugin: PluginItem;
  machineId: string | null;
  /** The tab has been opened. Until then only the listing is read. */
  visited: boolean;
}) {
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<Failure | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPluginFiles(plugin.name, machineId)
      .then((res) => {
        if (cancelled) return;
        setFiles(res.files);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(failureOf(e));
      });
    return () => {
      cancelled = true;
    };
  }, [plugin.name, machineId]);

  if (!visited) return null;
  return <PluginFilesBody plugin={plugin} files={files} error={error} />;
}

function PluginFilesBody({
  plugin,
  files,
  error,
}: {
  plugin: PluginItem;
  files: Record<string, string> | null;
  error: Failure | null;
}) {
  /** Collapsed directories: every one starts open, so the whole plugin is in view at once. */
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const isMobile = useIsMobile();

  const groups =
    files === null
      ? []
      : groupPluginFiles(
          Object.keys(files),
          plugin.skills.map((s) => s.name),
          S.plugins.detailHooks,
        );
  const tree = pluginTree(groups);
  const dirs = allDirs(tree);
  // The first file of the first group opens on arrival, so the pane is never empty while there
  // is something to read.
  const current = selected ?? groups[0]?.paths[0] ?? null;
  const text = current !== null && files !== null ? files[current] : undefined;
  const isMarkdown = current?.endsWith(".md") ?? false;
  const shown =
    text === undefined ? null : current?.endsWith("SKILL.md") ? withoutFrontmatter(text) : text;
  const reader = useReader(isMarkdown ? shown : null);
  const name = current === null ? plugin.name : (current.split("/").at(-1) ?? current);
  const segments = (current ?? plugin.name).split("/");

  const treePane = (
    <div className="h-full min-h-0 overflow-y-auto p-1">
      {files === null ? (
        <div className="flex flex-col gap-1.5 p-2" aria-busy>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </div>
      ) : (
        <Tree
          aria-label={S.files.treeLabel}
          value={current}
          onValueChange={(value) => {
            if (files[value] !== undefined) setSelected(value);
          }}
          expanded={dirs.filter((d) => !collapsed.has(d))}
          onExpandedChange={(open) => setCollapsed(new Set(dirs.filter((d) => !open.includes(d))))}
        >
          {treeItems(tree)}
        </Tree>
      )}
    </div>
  );

  const previewPane = (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Breadcrumb className="min-w-0 flex-1">
          <BreadcrumbList className="flex-nowrap">
            {segments.map((segment, i) => (
              <Fragment key={i}>
                {i > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem className="min-w-0">
                  {i === segments.length - 1 ? (
                    <BreadcrumbPage className="truncate">{segment}</BreadcrumbPage>
                  ) : (
                    <span className="truncate">{segment}</span>
                  )}
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        {isMarkdown && shown !== null && <ReaderControls reader={reader} />}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {shown === null ? (
          files === null ? (
            <Skeleton className="m-4 h-24" />
          ) : (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FileXIcon />
                </EmptyMedia>
                <EmptyDescription>{S.plugins.filePreviewUnavailable}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        ) : isMarkdown ? (
          <ReaderText reader={reader} text={shown} className="max-w-2xl p-4" />
        ) : (
          <SourcePreview name={name} text={shown} />
        )}
      </div>
    </div>
  );

  // A listing that failed, or came back empty, is one message across the tab: no tree pane
  // beside a preview of nothing.
  if (error !== null || (files !== null && groups.length === 0)) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderOpenIcon />
          </EmptyMedia>
          {error !== null ? (
            <EmptyDescription>{failureWords(error)}</EmptyDescription>
          ) : (
            <EmptyTitle>{S.plugins.detailFilesEmpty}</EmptyTitle>
          )}
        </EmptyHeader>
      </Empty>
    );
  }

  return isMobile ? (
    <div className="flex h-full flex-col">
      <div className="h-56 shrink-0 border-b">{treePane}</div>
      <div className="min-h-0 flex-1">{previewPane}</div>
    </div>
  ) : (
    <ResizablePanelGroup orientation="horizontal" className="h-full">
      <ResizablePanel defaultSize="32%" minSize="20%">
        {treePane}
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="68%">{previewPane}</ResizablePanel>
    </ResizablePanelGroup>
  );
}
