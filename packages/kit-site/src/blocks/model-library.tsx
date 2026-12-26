import * as React from "react"
import { PlusIcon } from "lucide-react"

import {
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  ListDetail,
  ListDetailBack,
  ListDetailContent,
  ListDetailList,
  ModelSelectorLogo,
  PageBar,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  SearchInput,
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"
import { brandMark } from "../site/brand-mark"

import { models, usd } from "./demo-data"

export const meta: BlockMeta = {
  description: {
    en: "Providers on the left, the chosen one’s models beside them",
    zh: "左边是 Provider，旁边是所选 Provider 的模型",
  },
  category: "lists",
  height: 640,
  replaces: "The Web App's Models page (library/model/src/web/models/models-page.tsx)",
}

/** A provider with a key can be used at once. `key` is the end of the key, never more of it. */
const providers = [
  { name: "Anthropic", key: "9a2c" },
  { name: "OpenAI", key: "71fe" },
  { name: "Google", key: null },
]

const catalog = [
  { ...models.opus, context: "200K" },
  { ...models.sonnet, context: "200K" },
  { ...models.haiku, context: "200K" },
  { ...models.gpt, context: "400K" },
  { ...models.gptMini, context: "400K" },
  { ...models.gemini, context: "1M" },
]

const copy = {
  en: {
    title: "Models",
    search: "Search models",
    add: "Add provider",
    all: "All providers",
    ready: "Ready to use",
    off: "Not connected",
    count: (n: number) => (n === 1 ? "1 model" : `${n} models`),
    key: "API key",
    noKey: "Its models can be used once there is a key.",
    changeKey: "Change key",
    addKey: "Add key",
    default: "Default",
    model: "Model",
    context: "Context",
    price: "Per million tokens",
    none: "No matching models",
    clear: "Clear search",
  },
  zh: {
    title: "模型库",
    search: "搜索模型",
    add: "添加 Provider",
    all: "全部 Provider",
    ready: "可以使用",
    off: "还没有连接",
    count: (n: number) => `${n} 个模型`,
    key: "API 密钥",
    noKey: "填写密钥后就能使用这里的模型。",
    changeKey: "更换密钥",
    addKey: "填写密钥",
    default: "默认",
    model: "模型",
    context: "上下文",
    price: "每百万 Token",
    none: "没有匹配的模型",
    clear: "清除搜索",
  },
}

function useCopy() {
  return copy[useKitLocale() === "zh" ? "zh" : "en"]
}

export default function ModelLibrary() {
  const t = useCopy()
  const [chosen, setChosen] = React.useState(providers[0].name)
  // With no room for both columns, whether the provider shows in place of the list.
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const q = query.trim().toLowerCase()
  const found = catalog.filter((m) => m.name.toLowerCase().includes(q))
  const listed = providers.filter((p) => found.some((m) => m.provider === p.name))
  // A search that leaves the chosen provider empty shows the first one that has something.
  const provider = listed.find((p) => p.name === chosen) ?? listed[0]

  const group = (title: string, items: typeof providers) =>
    items.length > 0 ? (
      <section aria-label={title}>
        <SidebarGroupLabel render={<h2 />}>{title}</SidebarGroupLabel>
        <SidebarMenu compact>
          {items.map((p) => (
            <SidebarMenuItem key={p.name}>
              <SidebarMenuButton
                size="compact"
                icon={<ModelSelectorLogo provider={p.name}>{brandMark(p.name)}</ModelSelectorLogo>}
                isActive={p === provider}
                aria-current={p === provider || undefined}
                onClick={() => {
                  setChosen(p.name)
                  setOpen(true)
                }}
              >
                <span>{p.name}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </section>
    ) : null

  return (
    <PageBar className="h-svh">
      <PageFrame>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{t.title}</PageHeaderTitle>
          </PageHeaderContent>
          <PageHeaderActions>
            <SearchInput size="sm" value={query} onValueChange={setQuery} placeholder={t.search} aria-label={t.search} />
            <Button variant="outline" size="sm">
              <PlusIcon />
              {t.add}
            </Button>
          </PageHeaderActions>
        </PageHeader>
        {provider ? (
          <ListDetail open={open} onOpenChange={setOpen}>
            <ListDetailList aria-label={t.title} className="flex flex-col gap-3">
              {group(t.ready, listed.filter((p) => p.key))}
              {group(t.off, listed.filter((p) => !p.key))}
            </ListDetailList>
            <ListDetailContent>
              <ListDetailBack>{t.all}</ListDetailBack>
              <Provider provider={provider} rows={found.filter((m) => m.provider === provider.name)} />
            </ListDetailContent>
          </ListDetail>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t.none}</EmptyTitle>
              <EmptyDescription>{query.trim()}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => setQuery("")}>
                {t.clear}
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </PageFrame>
    </PageBar>
  )
}

function Provider({ provider, rows }: { provider: (typeof providers)[number]; rows: typeof catalog }) {
  const t = useCopy()
  return (
    <div className="flex flex-col gap-4">
      <SettingsHero>
        <SettingsHeroMedia>
          <ModelSelectorLogo provider={provider.name} className="size-8">
            {brandMark(provider.name)}
          </ModelSelectorLogo>
        </SettingsHeroMedia>
        <SettingsHeroTitle>{provider.name}</SettingsHeroTitle>
        <SettingsHeroDescription>{t.count(rows.length)}</SettingsHeroDescription>
      </SettingsHero>
      <Item size="sm" variant="muted">
        <ItemContent>
          <ItemTitle className="font-normal">
            {t.key}
            {provider.key ? <span className="font-mono text-muted-foreground">…{provider.key}</span> : null}
          </ItemTitle>
          {provider.key ? null : <ItemDescription>{t.noKey}</ItemDescription>}
        </ItemContent>
        <ItemActions>
          <Button variant={provider.key ? "outline" : "default"} size="sm">
            {provider.key ? t.changeKey : t.addKey}
          </Button>
        </ItemActions>
      </Item>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t.model}</TableHead>
            <TableHead className="text-end">{t.context}</TableHead>
            <TableHead className="text-end">{t.price}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((m) => (
            <TableRow key={m.id}>
              <TableCell className="whitespace-normal">
                <span className="flex flex-wrap items-center gap-2">
                  {m.name}
                  {m.id === models.opus.id ? <Badge variant="secondary">{t.default}</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="text-end text-muted-foreground tabular-nums">{m.context}</TableCell>
              <TableCell className="text-end tabular-nums">{"rate" in m ? usd(m.rate) : "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
