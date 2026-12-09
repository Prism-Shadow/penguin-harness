import * as React from "react"
import {
  FolderIcon,
  RefreshCwIcon,
  SearchIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
  FileIcon,
  Image,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Markdown,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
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
    placeholder: "The preview shows the file's text here.",
    image: "An ice shelf under a low sun",
  },
  zh: {
    find: "查找文件",
    files: "文件",
    open: "在编辑器中打开",
    refresh: "刷新",
    placeholder: "预览会在这里显示文件内容。",
    image: "低垂太阳下的冰架",
  },
}

function useCopy() {
  return copy[useKitLocale() === "zh" ? "zh" : "en"]
}

export const meta = {
  description: {
    en: "A file browser: a searchable tree beside a preview of the chosen file, in a resizable frame with its own toolbar.",
    zh: "文件浏览器：可搜索的文件树，旁边预览选中的文件；两栏可拖动调整宽度，顶部有工具栏。",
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
    // The pane is the frame: the code fills it flat, with no well, edge or corner of its own.
    <CodeBlock className="min-h-full rounded-none border-0 bg-transparent">
      <CodeBlockActions className="absolute top-2 end-2">
        <CodeBlockCopyButton value={code} />
      </CodeBlockActions>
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
  const parts = path.split("/")
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Breadcrumb className="min-w-0 flex-1">
          <BreadcrumbList>
            {parts.map((p, i) => (
              <React.Fragment key={i}>
                {i > 0 ? <BreadcrumbSeparator /> : null}
                <BreadcrumbItem>{i === parts.length - 1 ? <BreadcrumbPage>{p}</BreadcrumbPage> : <span>{p}</span>}</BreadcrumbItem>
              </React.Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.open} />}>
            <SquareArrowOutUpRightIcon />
          </TooltipTrigger>
          <TooltipContent>{t.open}</TooltipContent>
        </Tooltip>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {path.endsWith(".svg") ? (
          <Image src={`${base}/images/ice-shelf.svg`} alt={t.image} className="m-4 aspect-video w-[calc(100%-2rem)] max-w-xl" />
        ) : path.endsWith(".md") && sources[path] ? (
          <Markdown className="max-w-2xl p-4">{sources[path]}</Markdown>
        ) : (
          <CodePreview path={path} code={code} />
        )}
      </div>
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
  const treePane = (
    <div className="flex h-full flex-col">
      <div className="border-b p-2">
        <InputGroup className="h-8">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.find} aria-label={t.find} />
        </InputGroup>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        <Tree
          aria-label={t.files}
          value={selected}
          onValueChange={(v) => {
            if (!folderPaths.includes(v)) setSelected(v)
          }}
          expanded={query ? folderPaths : expanded}
          onExpandedChange={setExpanded}
        >
          <Entries nodes={tree} query={query.trim().toLowerCase()} />
        </Tree>
      </div>
    </div>
  )

  return (
    <main className="flex h-svh flex-col p-3 sm:p-6">
      <div className="bg-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border shadow-sm">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
          <FolderIcon className="text-muted-foreground size-4" />
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">penguin-harness</h1>
          <span className="text-muted-foreground font-mono text-xs max-sm:hidden">main</span>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.refresh} />}>
              <RefreshCwIcon />
            </TooltipTrigger>
            <TooltipContent>{t.refresh}</TooltipContent>
          </Tooltip>
        </div>
        {isMobile ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="h-56 shrink-0 border-b">{treePane}</div>
            <div className="min-h-0 flex-1">
              <Preview path={selected} />
            </div>
          </div>
        ) : (
          <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
            <ResizablePanel defaultSize="28%" minSize="18%">
              {treePane}
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize="72%">
              <Preview path={selected} />
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </div>
    </main>
  )
}
