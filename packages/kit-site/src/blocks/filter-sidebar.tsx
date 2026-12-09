import * as React from "react"
import { BrainIcon, EyeIcon, LayersIcon, ListFilterIcon, SearchIcon } from "lucide-react"

import {
  Badge,
  Button,
  Checkbox,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  cn,
  useKitLocale,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A filter sidebar: search, one-of categories and checkbox facets with counts beside the results; on a phone the same filters open in a sheet.",
    zh: "筛选侧栏：搜索、单选分类和带数量的多选条件，结果列在旁边；手机上同样的筛选在底部面板里打开。",
  },
  category: "lists",
  height: 720,
  replaces: "LobeHub FilterSidebar, FilterOption and FilterRow; PenguinHarness dashboard FilterSidebar",
} as const

type Capability = "vision" | "tools" | "reasoning"
type Model = { id: string; name: string; provider: string; context: number; caps: Capability[]; note: { en: string; zh: string } }

const models: Model[] = [
  { id: "opus", name: "Claude Opus", provider: "Anthropic", context: 200, caps: ["vision", "tools", "reasoning"], note: { en: "Long agentic runs and hard refactors.", zh: "长时间的智能体任务和复杂重构。" } },
  { id: "sonnet", name: "Claude Sonnet", provider: "Anthropic", context: 1000, caps: ["vision", "tools", "reasoning"], note: { en: "The everyday default for coding sessions.", zh: "日常写代码会话的默认选择。" } },
  { id: "haiku", name: "Claude Haiku", provider: "Anthropic", context: 200, caps: ["vision", "tools"], note: { en: "Fast summaries, titles and triage.", zh: "快速摘要、标题和分诊。" } },
  { id: "gpt", name: "GPT-5", provider: "OpenAI", context: 400, caps: ["vision", "tools", "reasoning"], note: { en: "Second opinion on reviews.", zh: "评审时的第二意见。" } },
  { id: "gpt-mini", name: "GPT-5 mini", provider: "OpenAI", context: 400, caps: ["tools"], note: { en: "Cheap batch classification.", zh: "低成本的批量分类。" } },
  { id: "gemini", name: "Gemini 2.5 Pro", provider: "Google", context: 1000, caps: ["vision", "tools", "reasoning"], note: { en: "Whole-repository reading.", zh: "通读整个代码仓库。" } },
  {
    id: "local",
    name: "qwen3-coder-30b-a3b-instruct-q4_k_m-local-gguf",
    provider: "Local",
    context: 32,
    caps: ["tools"],
    note: { en: "Runs on this machine through a local server; nothing leaves the network.", zh: "通过本地服务在这台机器上运行，数据不出内网。" },
  },
]

const copy = {
  en: {
    title: "Models",
    filters: "Filters",
    search: "Search models",
    kind: "Show",
    kinds: { all: "All models", vision: "Sees images", reasoning: "Thinks first" },
    provider: "Provider",
    capability: "Can use",
    caps: { vision: "Images", tools: "Tools", reasoning: "Reasoning" } as Record<Capability, string>,
    context: (k: number) => (k >= 1000 ? `${k / 1000}M context` : `${k}k context`),
    count: (n: number) => (n === 1 ? "1 model" : `${n} models`),
    clear: "Clear filters",
    none: "No models match",
    noneHint: "Clear a filter or search for another name.",
  },
  zh: {
    title: "模型",
    filters: "筛选",
    search: "搜索模型",
    kind: "显示",
    kinds: { all: "全部模型", vision: "支持图像", reasoning: "支持推理" },
    provider: "提供方",
    capability: "能力",
    caps: { vision: "图像", tools: "工具", reasoning: "推理" } as Record<Capability, string>,
    context: (k: number) => (k >= 1000 ? `${k / 1000}M 上下文` : `${k}k 上下文`),
    count: (n: number) => `${n} 个模型`,
    clear: "清除筛选",
    none: "没有匹配的模型",
    noneHint: "清除一个筛选条件，或搜索其他名称。",
  },
}

type Kind = "all" | "vision" | "reasoning"
const kindIcons = { all: LayersIcon, vision: EyeIcon, reasoning: BrainIcon }
const providers = Array.from(new Set(models.map((m) => m.provider)))

interface Filters {
  query: string
  kind: Kind
  providers: string[]
  caps: Capability[]
}

function apply(f: Filters, except?: "kind" | "providers" | "caps") {
  const q = f.query.trim().toLowerCase()
  return models.filter(
    (m) =>
      (!q || m.name.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q)) &&
      (except === "kind" || f.kind === "all" || m.caps.includes(f.kind)) &&
      (except === "providers" || f.providers.length === 0 || f.providers.includes(m.provider)) &&
      (except === "caps" || f.caps.every((c) => m.caps.includes(c)))
  )
}

function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

/** The rail's content, drawn in the sidebar on a wide screen and in a sheet on a phone. */
function FilterPanel({ f, set, t, idPrefix }: { f: Filters; set: (f: Filters) => void; t: (typeof copy)["en"]; idPrefix: string }) {
  return (
    <div className="flex flex-col gap-6">
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput value={f.query} onChange={(e) => set({ ...f, query: e.target.value })} placeholder={t.search} aria-label={t.search} />
      </InputGroup>

      {/* One-of options: buttons that hold their pressed state, with the count each would show. */}
      <div role="group" aria-label={t.kind} className="flex flex-col gap-0.5">
        {(Object.keys(t.kinds) as Kind[]).map((k) => {
          const Icon = kindIcons[k]
          const n = apply({ ...f, kind: k }).length
          const on = f.kind === k
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              onClick={() => set({ ...f, kind: k })}
              className={cn(
                "flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
                "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset",
                on ? "bg-accent text-foreground font-medium" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <Icon />
              <span className="min-w-0 flex-1 truncate text-start">{t.kinds[k]}</span>
              <span className="text-muted-foreground text-xs tabular-nums">{n}</span>
            </button>
          )
        })}
      </div>

      <FieldSet className="px-2">
        <FieldLegend variant="label">{t.provider}</FieldLegend>
        <FieldGroup className="gap-2.5">
          {providers.map((p) => {
            const id = `${idPrefix}-provider-${p}`
            return (
              <Field key={p} orientation="horizontal">
                <Checkbox id={id} checked={f.providers.includes(p)} onCheckedChange={() => set({ ...f, providers: toggle(f.providers, p) })} />
                <FieldLabel htmlFor={id} className="flex-1 font-normal">
                  {p}
                </FieldLabel>
                <span className="text-muted-foreground text-xs tabular-nums">{apply({ ...f, providers: [p] }).length}</span>
              </Field>
            )
          })}
        </FieldGroup>
      </FieldSet>

      <FieldSet className="px-2">
        <FieldLegend variant="label">{t.capability}</FieldLegend>
        <FieldGroup className="gap-2.5">
          {(Object.keys(t.caps) as Capability[]).map((c) => {
            const id = `${idPrefix}-cap-${c}`
            return (
              <Field key={c} orientation="horizontal">
                <Checkbox id={id} checked={f.caps.includes(c)} onCheckedChange={() => set({ ...f, caps: toggle(f.caps, c) })} />
                <FieldLabel htmlFor={id} className="flex-1 font-normal">
                  {t.caps[c]}
                </FieldLabel>
                <span className="text-muted-foreground text-xs tabular-nums">{apply({ ...f, caps: toggle(f.caps.filter((x) => x !== c), c) }).length}</span>
              </Field>
            )
          })}
        </FieldGroup>
      </FieldSet>
    </div>
  )
}

const empty: Filters = { query: "", kind: "all", providers: [], caps: [] }

export default function FilterSidebarBlock() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [f, setF] = React.useState<Filters>({ ...empty, providers: ["Anthropic", "OpenAI", "Local"] })
  const results = apply(f)
  const active = f.kind !== "all" || f.providers.length > 0 || f.caps.length > 0 || f.query !== ""

  return (
    <div className="flex min-h-svh">
      <aside aria-label={t.filters} className="bg-sidebar sticky top-0 h-svh w-64 shrink-0 overflow-y-auto border-e p-3 max-md:hidden">
        <FilterPanel f={f} set={setF} t={t} idPrefix="rail" />
      </aside>
      <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6">
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-xl font-semibold tracking-tight">{t.title}</h1>
          <span className="text-muted-foreground text-sm tabular-nums">{t.count(results.length)}</span>
          <div className="ms-auto flex items-center gap-2">
            {active ? (
              <Button variant="ghost" size="sm" onClick={() => setF(empty)}>
                {t.clear}
              </Button>
            ) : null}
            <Sheet>
              <SheetTrigger render={<Button variant="outline" size="sm" className="md:hidden" />}>
                <ListFilterIcon />
                {t.filters}
              </SheetTrigger>
              <SheetContent side="bottom" className="max-h-[85svh]">
                <SheetHeader>
                  <SheetTitle>{t.filters}</SheetTitle>
                </SheetHeader>
                <div className="overflow-y-auto px-4 pb-6">
                  <FilterPanel f={f} set={setF} t={t} idPrefix="sheet" />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </header>

        {results.length === 0 ? (
          <Empty className="flex-none border">
            <EmptyHeader>
              <EmptyTitle>{t.none}</EmptyTitle>
              <EmptyDescription>{t.noneHint}</EmptyDescription>
            </EmptyHeader>
            <Button variant="outline" size="sm" onClick={() => setF(empty)}>
              {t.clear}
            </Button>
          </Empty>
        ) : (
          <ItemGroup className="rounded-xl border">
            {results.map((m, i) => (
              <React.Fragment key={m.id}>
                {i > 0 ? <ItemSeparator /> : null}
                <Item>
                  <ItemContent>
                    <ItemTitle>{m.name}</ItemTitle>
                    <ItemDescription>{m.note[lang]}</ItemDescription>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Badge variant="outline">{m.provider}</Badge>
                      <Badge variant="outline">{t.context(m.context)}</Badge>
                      {m.caps.map((c) => (
                        <Badge key={c} variant="outline">
                          {t.caps[c]}
                        </Badge>
                      ))}
                    </div>
                  </ItemContent>
                </Item>
              </React.Fragment>
            ))}
          </ItemGroup>
        )}
      </main>
    </div>
  )
}
