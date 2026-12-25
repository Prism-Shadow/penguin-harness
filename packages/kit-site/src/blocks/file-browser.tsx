import * as React from "react"
import { RefreshCwIcon, SquareArrowOutUpRightIcon } from "lucide-react"

import {
  BreadcrumbTrail,
  Button,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderDescription,
  ChatHeaderTitle,
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  FileIcon,
  Image,
  Markdown,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  ScrollArea,
  SearchInput,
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
    placeholder: "选择一个文件即可预览",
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
  replaces: "PenguinHarness FileBrowser, FilesFrame, TreePane and PreviewPane",
} as const

type Node = { name: string; path: string; children?: Node[] }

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
              { name: "index.ts", path: "packages/kit/src/index.ts" },
              { name: "button.tsx", path: "packages/kit/src/button.tsx" },
              { name: "dialog.tsx", path: "packages/kit/src/dialog.tsx" },
            ],
          },
          { name: "DESIGN.md", path: "packages/kit/DESIGN.md" },
          { name: "ice-shelf.svg", path: "packages/kit/ice-shelf.svg" },
          { name: "package.json", path: "packages/kit/package.json" },
        ],
      },
    ],
  },
  { name: "README.md", path: "README.md" },
  { name: "pnpm-workspace.yaml", path: "pnpm-workspace.yaml" },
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
          <span className="truncate">{n.name}</span>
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
      <CodeBlockContent>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

function Preview({ path }: { path: string }) {
  const t = useCopy()
  const code = sources[path] ?? `// ${path}\n// ${t.placeholder}`
  const isImage = path.endsWith(".svg")
  const isText = path.endsWith(".md") && path in sources
  return (
    <div className="flex h-full min-w-0 flex-col">
      <ChatHeader>
        <BreadcrumbTrail items={path.split("/").map((label) => ({ label }))} aria-label={t.path} className="flex-1" />
        <ChatHeaderActions>
          {isImage || isText ? null : <CodeBlockCopyButton value={code} size="icon-sm" />}
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.open} />}>
              <SquareArrowOutUpRightIcon />
            </TooltipTrigger>
            <TooltipContent>{t.open}</TooltipContent>
          </Tooltip>
        </ChatHeaderActions>
      </ChatHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-4">
          {isImage ? (
            <Image src={`${base}/images/ice-shelf.svg`} alt={t.image} className="aspect-video max-w-xl" />
          ) : isText ? (
            <Markdown className="max-w-2xl">{sources[path]}</Markdown>
          ) : (
            <CodePreview path={path} code={code} />
          )}
        </div>
      </ScrollArea>
    </div>
  )
}

const folderPaths = folders(tree)

export default function FileBrowser() {
  const t = useCopy()
  const [selected, setSelected] = React.useState("packages/kit/src/button.tsx")
  const [query, setQuery] = React.useState("")
  const [expanded, setExpanded] = React.useState(() => folderPaths)
  const isMobile = useIsMobile()
  const search = query.trim()
  const files = (
    <div className="flex h-full flex-col">
      <div className="p-2">
        <SearchInput value={query} onValueChange={setQuery} placeholder={t.find} aria-label={t.find} />
      </div>
      {tree.some((node) => matches(node, search.toLowerCase())) ? (
        <ScrollArea className="min-h-0 flex-1">
          <div className="p-2 pt-0">
            <Tree
              aria-label={t.files}
              value={selected}
              onValueChange={(v) => {
                if (!folderPaths.includes(v)) setSelected(v)
              }}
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
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>penguin-harness</ChatHeaderTitle>
          <ChatHeaderDescription>main</ChatHeaderDescription>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.refresh} />}>
              <RefreshCwIcon />
            </TooltipTrigger>
            <TooltipContent>{t.refresh}</TooltipContent>
          </Tooltip>
        </ChatHeaderActions>
      </ChatHeader>
      {/* On a phone the preview stands under the files, on a wide screen beside them. */}
      <ResizablePanelGroup key={isMobile ? "phone" : "wide"} orientation={isMobile ? "vertical" : "horizontal"} className="min-h-0 flex-1">
        <ResizablePanel defaultSize={isMobile ? "40%" : "28%"} minSize="18%">
          {files}
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={isMobile ? "60%" : "72%"} minSize="30%">
          <Preview path={selected} />
        </ResizablePanel>
      </ResizablePanelGroup>
    </main>
  )
}
