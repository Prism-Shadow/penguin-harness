import * as React from "react"
import {
  ChevronRightIcon,
  FileCodeIcon,
  FileTextIcon,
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useHighlightedCode,
  useIsMobile,
} from "@prismshadow/penguin-kit"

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
}

function lang(path: string) {
  return path.endsWith(".tsx") ? "tsx" : path.endsWith(".ts") ? "ts" : path.endsWith(".json") ? "json" : path.endsWith(".md") ? "md" : "text"
}

function matches(node: Node, q: string): boolean {
  return node.name.toLowerCase().includes(q) || !!node.children?.some((c) => matches(c, q))
}

function TreeNode({ node, depth, selected, onSelect, query }: { node: Node; depth: number; selected: string; onSelect: (p: string) => void; query: string }) {
  if (query && !matches(node, query)) return null
  const pad = { paddingInlineStart: `${depth * 12 + 8}px` }
  if (node.children) {
    return (
      <Collapsible defaultOpen>
        <CollapsibleTrigger
          className="group/tree hover:bg-muted focus-visible:ring-ring flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset [&_svg]:size-3.5 [&_svg]:shrink-0"
          style={pad}
        >
          <ChevronRightIcon className="text-muted-foreground transition-transform group-data-[panel-open]/tree:rotate-90" />
          <FolderIcon className="text-muted-foreground" />
          <span className="truncate">{node.name}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {node.children.map((c) => (
            <TreeNode key={c.path} node={c} depth={depth + 1} selected={selected} onSelect={onSelect} query={query} />
          ))}
        </CollapsibleContent>
      </Collapsible>
    )
  }
  const Icon = /\.(tsx?|json|ya?ml)$/.test(node.name) ? FileCodeIcon : FileTextIcon
  return (
    <button
      type="button"
      onClick={() => onSelect(node.path)}
      aria-current={node.path === selected ? "true" : undefined}
      className={cn(
        "focus-visible:ring-ring flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset [&_svg]:size-3.5 [&_svg]:shrink-0",
        node.path === selected ? "bg-accent text-foreground font-medium" : "hover:bg-muted text-muted-foreground hover:text-foreground"
      )}
      style={{ paddingInlineStart: `${depth * 12 + 8 + 20}px` }}
    >
      <Icon />
      <span className="truncate">{node.name}</span>
    </button>
  )
}

function Preview({ path }: { path: string }) {
  const code = sources[path] ?? `// ${path}\n// The preview shows the file's text here.`
  const lines = useHighlightedCode(code, lang(path))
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
          <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Open in editor" />}>
            <SquareArrowOutUpRightIcon />
          </TooltipTrigger>
          <TooltipContent>Open in editor</TooltipContent>
        </Tooltip>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <CodeBlock>
          <CodeBlockActions className="absolute top-2 right-2">
            <CodeBlockCopyButton value={code} />
          </CodeBlockActions>
          <CodeBlockContent>
            {lines.map((line, i) => (
              <CodeBlockLine key={i}>{line}</CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      </div>
    </div>
  )
}

export default function FileBrowser() {
  const [selected, setSelected] = React.useState("packages/kit/src/button.tsx")
  const [query, setQuery] = React.useState("")
  const isMobile = useIsMobile()
  const treePane = (
    <div className="flex h-full flex-col">
      <div className="border-b p-2">
        <InputGroup className="h-8">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a file" aria-label="Find a file" />
        </InputGroup>
      </div>
      <nav aria-label="Files" className="min-h-0 flex-1 overflow-y-auto p-1">
        {tree.map((n) => (
          <TreeNode key={n.path} node={n} depth={0} selected={selected} onSelect={setSelected} query={query.trim().toLowerCase()} />
        ))}
      </nav>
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
            <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Refresh" />}>
              <RefreshCwIcon />
            </TooltipTrigger>
            <TooltipContent>Refresh</TooltipContent>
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
