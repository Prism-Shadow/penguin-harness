import * as React from "react"
import { BrainIcon, EyeIcon, LayersIcon, ListFilterIcon, MonitorIcon } from "lucide-react"

import {
  Button,
  Checkbox,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  ModelSelectorLogo,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  SearchInput,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useKitLocale,
  useSidebar,
} from "@prismshadow/penguin-kit"

import { brandMark } from "../site/brand-mark"

import { models } from "./demo-data"

export const meta = {
  description: {
    en: "Filter sidebar with counts",
    zh: "带计数的筛选侧边栏",
  },
  category: "lists",
  height: 720,
  replaces: "LobeHub FilterSidebar, FilterOption and FilterRow; PenguinHarness dashboard FilterSidebar",
} as const

type Capability = "vision" | "tools" | "reasoning"
type Model = { id: string; name: string; provider: string; context: number; caps: Capability[]; note: { en: string; zh: string } }

const ids = (m: { id: string; name: string; provider: string }) => ({ id: m.id, name: m.name, provider: m.provider })

const catalogue: Model[] = [
  { ...ids(models.opus), context: 200, caps: ["vision", "tools", "reasoning"], note: { en: "Long agentic runs and hard refactors.", zh: "长时间的 Agent 任务和复杂重构。" } },
  { ...ids(models.sonnet), context: 1000, caps: ["vision", "tools", "reasoning"], note: { en: "The everyday default for coding sessions.", zh: "日常写代码会话的默认选择。" } },
  { ...ids(models.haiku), context: 200, caps: ["vision", "tools"], note: { en: "Fast summaries, titles and triage.", zh: "快速摘要、标题和分诊。" } },
  { ...ids(models.gpt), context: 400, caps: ["vision", "tools", "reasoning"], note: { en: "Second opinion on reviews.", zh: "评审时的第二意见。" } },
  { ...ids(models.gptMini), context: 400, caps: ["tools"], note: { en: "Cheap batch classification.", zh: "低成本的批量分类。" } },
  { ...ids(models.gemini), context: 1000, caps: ["vision", "tools", "reasoning"], note: { en: "Whole-repository reading.", zh: "通读整个代码仓库。" } },
  {
    id: "local",
    name: "qwen3-coder-30b-a3b-instruct-q4_k_m-local-gguf",
    provider: "Local",
    context: 32,
    caps: ["tools"],
    note: { en: "Runs on this machine through a local server; nothing leaves the network.", zh: "通过本地服务在本机上运行，数据不出内网。" },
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
    providerName: (p: string) => p,
    capability: "Can use",
    caps: { vision: "Images", tools: "Tools", reasoning: "Reasoning" } as Record<Capability, string>,
    context: (k: number) => (k >= 1000 ? `${k / 1000}M context` : `${k}k context`),
    comma: ", ",
    count: (n: number, of: number) => (n === of ? `${of} models` : `${n} of ${of} models`),
    clear: "Show all models",
    none: (query: string) => (query ? `No models match “${query}” with these filters` : "No models match these filters"),
  },
  zh: {
    title: "模型",
    filters: "筛选",
    search: "搜索模型",
    kind: "显示",
    kinds: { all: "全部模型", vision: "支持图像", reasoning: "支持推理" },
    provider: "Provider",
    providerName: (p: string) => (p === "Local" ? "本地" : p),
    capability: "能力",
    caps: { vision: "图像", tools: "工具", reasoning: "推理" } as Record<Capability, string>,
    context: (k: number) => (k >= 1000 ? `${k / 1000}M 上下文` : `${k}k 上下文`),
    comma: "、",
    count: (n: number, of: number) => (n === of ? `共 ${of} 个模型` : `${of} 个模型中的 ${n} 个`),
    clear: "显示全部模型",
    none: (query: string) => (query ? `没有模型同时匹配「${query}」和这些筛选条件` : "没有模型匹配这些筛选条件"),
  },
}

type Kind = "all" | "vision" | "reasoning"
const kindIcons = { all: LayersIcon, vision: EyeIcon, reasoning: BrainIcon }
const providers = Array.from(new Set(catalogue.map((m) => m.provider)))

interface Filters {
  query: string
  kind: Kind
  providers: string[]
  caps: Capability[]
}

function apply(f: Filters) {
  const q = f.query.trim().toLowerCase()
  return catalogue.filter(
    (m) =>
      (!q || m.name.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q)) &&
      (f.kind === "all" || m.caps.includes(f.kind)) &&
      (f.providers.length === 0 || f.providers.includes(m.provider)) &&
      f.caps.every((c) => m.caps.includes(c))
  )
}

function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

const all: Filters = { query: "", kind: "all", providers: [], caps: [] }

export default function FilterSidebarBlock() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [filters, setFilters] = React.useState<Filters>({ ...all, providers: ["Anthropic", "OpenAI", "Local"] })
  const results = apply(filters)

  return (
    <SidebarProvider>
      <FilterSidebar filters={filters} onChange={setFilters} />
      <SidebarInset>
        <PageFrame>
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>{t.title}</PageHeaderTitle>
              <PageHeaderDescription>{t.count(results.length, catalogue.length)}</PageHeaderDescription>
            </PageHeaderContent>
            <PageHeaderActions>
              {results.length > 0 && results.length < catalogue.length ? (
                <Button variant="ghost" onClick={() => setFilters(all)}>
                  {t.clear}
                </Button>
              ) : null}
              <SearchInput
                value={filters.query}
                onValueChange={(query) => setFilters({ ...filters, query })}
                placeholder={t.search}
                aria-label={t.search}
              />
              <FiltersButton />
            </PageHeaderActions>
          </PageHeader>

          {results.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t.none(filters.query.trim())}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => setFilters(all)}>
                  {t.clear}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            // Out by a row's own padding, so that names stand under the title.
            <div className="-mx-3">
              <ItemGroup>
                {results.map((m, i) => (
                  <React.Fragment key={m.id}>
                    {i > 0 ? <ItemSeparator /> : null}
                    <Item>
                      <ItemMedia>
                        <ModelSelectorLogo provider={m.provider}>
                          {m.provider === "Local" ? <MonitorIcon /> : brandMark(m.provider)}
                        </ModelSelectorLogo>
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle>{m.name}</ItemTitle>
                        <ItemDescription>{m.note[lang]}</ItemDescription>
                        <MetaLine>
                          <MetaLineItem>{t.providerName(m.provider)}</MetaLineItem>
                          <MetaLineItem>{t.context(m.context)}</MetaLineItem>
                          <MetaLineItem>{m.caps.map((c) => t.caps[c]).join(t.comma)}</MetaLineItem>
                        </MetaLine>
                      </ItemContent>
                    </Item>
                  </React.Fragment>
                ))}
              </ItemGroup>
            </div>
          )}
        </PageFrame>
      </SidebarInset>
    </SidebarProvider>
  )
}

/** On a phone the sidebar is a sheet, and this opens it. */
function FiltersButton() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const { isMobile, toggleSidebar } = useSidebar()
  if (!isMobile) return null
  return (
    <Button variant="outline" onClick={toggleSidebar}>
      <ListFilterIcon />
      {t.filters}
    </Button>
  )
}

/** Every count is of the whole catalogue, so the numbers stand still while filters change. */
function FilterSidebar({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <Sidebar aria-label={t.filters}>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t.kind}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {(Object.keys(t.kinds) as Kind[]).map((kind) => {
                const Icon = kindIcons[kind]
                const on = filters.kind === kind
                return (
                  <SidebarMenuItem key={kind}>
                    <SidebarMenuButton isActive={on} aria-pressed={on} onClick={() => onChange({ ...filters, kind })}>
                      <Icon />
                      <span>{t.kinds[kind]}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge>
                      {kind === "all" ? catalogue.length : catalogue.filter((m) => m.caps.includes(kind)).length}
                    </SidebarMenuBadge>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <Checks
          title={t.provider}
          options={providers.map((p) => ({
            value: p,
            label: t.providerName(p),
            count: catalogue.filter((m) => m.provider === p).length,
          }))}
          value={filters.providers}
          onToggle={(p) => onChange({ ...filters, providers: toggle(filters.providers, p) })}
        />
        <Checks
          title={t.capability}
          options={(Object.keys(t.caps) as Capability[]).map((c) => ({
            value: c,
            label: t.caps[c],
            count: catalogue.filter((m) => m.caps.includes(c)).length,
          }))}
          value={filters.caps}
          onToggle={(c) => onChange({ ...filters, caps: toggle(filters.caps, c as Capability) })}
        />
      </SidebarContent>
    </Sidebar>
  )
}

function Checks({
  title,
  options,
  value,
  onToggle,
}: {
  title: string
  options: { value: string; label: string; count: number }[]
  value: string[]
  onToggle: (value: string) => void
}) {
  const id = React.useId()
  return (
    <SidebarGroup role="group" aria-labelledby={id}>
      <SidebarGroupLabel id={id}>{title}</SidebarGroupLabel>
      <SidebarGroupContent className="px-2">
        <FieldGroup className="gap-3">
          {options.map((option) => (
            <Field key={option.value} orientation="horizontal">
              <Checkbox
                id={`${id}-${option.value}`}
                checked={value.includes(option.value)}
                onCheckedChange={() => onToggle(option.value)}
              />
              <FieldLabel htmlFor={`${id}-${option.value}`} className="flex-1 font-normal">
                {option.label}
              </FieldLabel>
              <span className="text-xs text-muted-foreground tabular-nums">{option.count}</span>
            </Field>
          ))}
        </FieldGroup>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
