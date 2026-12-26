import * as React from "react"
import { FileIcon as FileGlyph, FolderTreeIcon, RefreshCwIcon, SquareArrowOutUpRightIcon } from "lucide-react"

import {
  BreadcrumbTrail,
  Button,
  ChatHeader,
  ChatHeaderActions,
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FileIcon,
  Image,
  Markdown,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  ScrollArea,
  SearchInput,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
  useHighlightedCode,
  useIsMobile,
  useKitLocale,
} from "@prismshadow/penguin-kit"

const copy = {
  en: {
    find: "Find a file",
    files: "Files",
    open: "Open in editor",
    refresh: "Refresh",
    tree: "File tree",
    placeholder: "Choose a file to preview it",
    path: "File path",
    none: (query: string) => `No file matches “${query}”`,
    clear: "Clear search",
    image: "An ice shelf under a low sun",
  },
  zh: {
    find: "查找文件",
    files: "文件",
    open: "在编辑器中打开",
    refresh: "刷新",
    tree: "文件树",
    placeholder: "选择一个文件以预览",
    path: "文件路径",
    none: (query: string) => `没有文件匹配「${query}」`,
    clear: "清除搜索",
    image: "低垂太阳下的冰架",
  },
}

function useCopy() {
  return copy[useKitLocale() === "zh" ? "zh" : "en"]
}

export const meta = {
  description: {
    en: "File tree with a preview",
    zh: "带预览的文件树",
  },
  category: "files",
  featured: true,
  height: 640,
  replaces: "The Web App's Files panel (library/workspace/src/web/files)",
} as const

type Node = { name: string; path: string; size?: string; children?: Node[] }

const tree: Node[] = [
  {
    name: "packages",
    path: "packages",
    children: [
      {
        name: "kit",
        path: "packages/kit",
        children: [
          {
            name: "src",
            path: "packages/kit/src",
            children: [
              { name: "index.ts", path: "packages/kit/src/index.ts", size: "2.4 KB" },
              { name: "button.tsx", path: "packages/kit/src/button.tsx", size: "812 B" },
              { name: "dialog.tsx", path: "packages/kit/src/dialog.tsx", size: "3.1 KB" },
            ],
          },
          { name: "DESIGN.md", path: "packages/kit/DESIGN.md", size: "402 B" },
          { name: "ice-shelf.svg", path: "packages/kit/ice-shelf.svg", size: "5.6 KB" },
          { name: "package.json", path: "packages/kit/package.json", size: "1.2 KB" },
        ],
      },
    ],
  },
  { name: "README.md", path: "README.md", size: "4.8 KB" },
  { name: "pnpm-workspace.yaml", path: "pnpm-workspace.yaml", size: "96 B" },
]

const sources: Record<string, string> = {
  "packages/kit/src/button.tsx": `import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "../lib/utils"

const buttonVariants = cva("pk-button inline-flex shrink-0 items-center", {
  variants: {
    variant: { default: "pk-button-variant-default", outline: "pk-button-variant-outline" },
    size: { default: "pk-button-size-default", sm: "pk-button-size-sm" },
  },
  defaultVariants: { variant: "default", size: "default" },
})

function Button({ className, variant, size, ...props }: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
}

export { Button, buttonVariants }`,
  "packages/kit/DESIGN.md": `# Penguin Kit design language

The interface has one job: **let a person see at a glance what their agents are doing** and step in quickly when needed.

## Principles

1. Calm by default, loud only when it needs the person.
2. Dense, not cramped: 32px controls, 13–14px UI text.
3. The brand is the logo: no bars, stripes or markers.

| Surface | Radius |
| --- | --- |
| Control | \`radius-md\` |
| Card | \`radius-xl\` |
`,
}

const base = import.meta.env.BASE_URL.replace(/\/$/, "")

function lang(path: string) {
  return path.endsWith(".tsx") ? "tsx" : path.endsWith(".ts") ? "ts" : path.endsWith(".json") ? "json" : path.endsWith(".md") ? "md" : "text"
}

function matches(node: Node, q: string): boolean {
  return node.name.toLowerCase().includes(q) || !!node.children?.some((c) => matches(c, q))
}

function folders(nodes: Node[]): string[] {
  return nodes.flatMap((n) => (n.children ? [n.path, ...folders(n.children)] : []))
}

function Entries({ nodes, query }: { nodes: Node[]; query: string }) {
  return nodes
    .filter((n) => !query || matches(n, query))
    .map((n) => (
      <TreeItem key={n.path} value={n.path}>
        <TreeItemLabel title={n.path}>
          <FileIcon type={n.children ? "folder" : "file"} name={n.name} />
          <span className="min-w-0 flex-1 truncate">{n.name}</span>
          {n.size ? <span className="ps-2 text-xs text-muted-foreground tabular-nums">{n.size}</span> : null}
        </TreeItemLabel>
        {n.children ? (
          <TreeGroup>
            <Entries nodes={n.children} query={query} />
          </TreeGroup>
        ) : null}
      </TreeItem>
    ))
}

function CodePreview({ path, code }: { path: string; code: string }) {
  const lines = useHighlightedCode(code, lang(path))
  return (
    <CodeBlock>
      <CodeBlockContent lineNumbers>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

function codeOf(path: string) {
  return sources[path] ?? `// ${path}`
}

function Preview({ path }: { path: string | null }) {
  const t = useCopy()
  if (path === null) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileGlyph />
          </EmptyMedia>
          <EmptyTitle>{t.placeholder}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <ScrollArea className="h-full">
      <div className="p-4">
        {path.endsWith(".svg") ? (
          <Image src={`${base}/images/ice-shelf.svg`} alt={t.image} className="aspect-video max-w-xl" />
        ) : path.endsWith(".md") && path in sources ? (
          <Markdown className="max-w-2xl">{sources[path]}</Markdown>
        ) : (
          <CodePreview path={path} code={codeOf(path)} />
        )}
      </div>
    </ScrollArea>
  )
}

/** An icon button of the bars, with its name as the hint. */
function Action({ label, children, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} {...props} />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

const folderPaths = folders(tree)

export default function FileBrowser() {
  const t = useCopy()
  const isMobile = useIsMobile()
  const [selected, setSelected] = React.useState<string | null>("packages/kit/src/button.tsx")
  const [showTree, setShowTree] = React.useState(true)
  const [query, setQuery] = React.useState("")
  const [expanded, setExpanded] = React.useState(() => folderPaths)
  const search = query.trim()

  function open(path: string) {
    if (folderPaths.includes(path)) return
    setSelected(path)
    // One column on a phone: a file takes the place of the tree.
    if (isMobile) setShowTree(false)
  }

  const files = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b p-2">
        <SearchInput size="sm" value={query} onValueChange={setQuery} placeholder={t.find} aria-label={t.find} className="min-w-0 flex-1" />
        <Action label={t.refresh}>
          <RefreshCwIcon />
        </Action>
      </div>
      {tree.some((node) => matches(node, search.toLowerCase())) ? (
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-2">
            <Tree
              aria-label={t.files}
              value={selected ?? undefined}
              onValueChange={open}
              expanded={search ? folderPaths : expanded}
              onExpandedChange={setExpanded}
            >
              <Entries nodes={tree} query={search.toLowerCase()} />
            </Tree>
          </div>
        </ScrollArea>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t.none(search)}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => setQuery("")}>
              {t.clear}
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  )

  return (
    <main className="flex h-svh flex-col">
      {/* One bar for both columns: the tree's switch, where the open file is, and what can be done with it. */}
      <ChatHeader>
        <Tooltip>
          <TooltipTrigger render={<Toggle size="icon-sm" aria-label={t.tree} pressed={showTree} onPressedChange={setShowTree} />}>
            <FolderTreeIcon />
          </TooltipTrigger>
          <TooltipContent>{t.tree}</TooltipContent>
        </Tooltip>
        <BreadcrumbTrail
          items={["penguin-harness", ...(selected?.split("/") ?? [])].map((label) => ({ label }))}
          aria-label={t.path}
          className="min-w-0 flex-1"
        />
        {selected ? (
          <ChatHeaderActions>
            {selected.endsWith(".svg") ? null : <CodeBlockCopyButton value={codeOf(selected)} size="icon-sm" />}
            <Action label={t.open}>
              <SquareArrowOutUpRightIcon />
            </Action>
          </ChatHeaderActions>
        ) : null}
      </ChatHeader>
      {isMobile ? (
        <div className="min-h-0 flex-1">{showTree ? files : <Preview path={selected} />}</div>
      ) : (
        <ResizablePanelGroup key={String(showTree)} orientation="horizontal" className="min-h-0 flex-1">
          {showTree ? (
            <>
              <ResizablePanel defaultSize="28%" minSize="18%">
                {files}
              </ResizablePanel>
              <ResizableHandle withHandle />
            </>
          ) : null}
          <ResizablePanel defaultSize={showTree ? "72%" : "100%"} minSize="30%">
            <Preview path={selected} />
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </main>
  )
}
