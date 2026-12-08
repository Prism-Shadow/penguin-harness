/**
 * The home page's card wall. Like ui.shadcn.com's, it is built only from kit components, but its
 * subject is ours: sessions, tool approvals, models, machines. It doubles as the design-language
 * specimen the review loop screenshots, so every card has Chinese and worst-case content.
 */
import {
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  CircleDashedIcon,
  CpuIcon,
  FolderGit2Icon,
  PaperclipIcon,
  ServerIcon,
  ShieldCheckIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react"
import {
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Kbd,
  Progress,
  ProgressLabel,
  ProgressValue,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit"

import { usePrefs } from "../site/prefs"
import { useScrollFocusable } from "../site/scroll-focus"
import { content } from "./content"

function Sessions() {
  const c = useContent()
  return (
    <Card data-card="sessions">
      <CardHeader>
        <CardTitle>{c.sessions.title}</CardTitle>
        <CardDescription>{c.sessions.description}</CardDescription>
        <CardAction>
          <Tabs defaultValue="active">
            <TabsList>
              <TabsTrigger value="active">{c.sessions.active}</TabsTrigger>
              <TabsTrigger value="all">{c.sessions.all}</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-1">
          {c.sessions.items.map((s) => (
            <Item key={s.title} size="sm" className="px-2">
              <ItemMedia variant="icon">
                {s.state === "running" ? (
                  <CircleDashedIcon className="text-brand-ink animate-spin [animation-duration:3s]" />
                ) : s.state === "waiting" ? (
                  <ShieldCheckIcon className="text-warning" />
                ) : (
                  <CheckIcon className="text-muted-foreground" />
                )}
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full">
                  <span className="truncate" title={s.title}>
                    {s.title}
                  </span>
                </ItemTitle>
                <ItemDescription className="truncate" title={s.meta}>
                  {s.meta}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <span className="text-muted-foreground text-xs tabular-nums">{s.time}</span>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}

function Approval() {
  const preRef = useScrollFocusable<HTMLPreElement>()
  const c = useContent()
  return (
    <Card
      data-card="approval"
      className="before:bg-warning relative before:absolute before:inset-y-4 before:left-0 before:w-0.5 before:rounded-full"
    >
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TerminalIcon className="text-warning size-4" />
          {c.approval.title}
        </CardTitle>
        <CardDescription>{c.approval.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <pre ref={preRef} className="bg-code text-code-foreground overflow-x-auto rounded-md border px-3 py-2.5 font-mono text-[12.5px] leading-relaxed">
          <code>{c.approval.command}</code>
        </pre>
        <p className="text-muted-foreground text-sm">{c.approval.reason}</p>
      </CardContent>
      <CardFooter className="gap-2">
        <Button variant="outline" className="flex-1">
          <XIcon />
          {c.approval.deny}
        </Button>
        <Button className="flex-1">
          <CheckIcon />
          {c.approval.allow}
        </Button>
      </CardFooter>
    </Card>
  )
}

function Usage() {
  const c = useContent()
  return (
    <Card data-card="usage">
      <CardHeader>
        <CardTitle>{c.usage.title}</CardTitle>
        <CardDescription>{c.usage.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex items-baseline gap-2">
          <span className="font-heading text-3xl font-semibold">{c.usage.total}</span>
          <span className="text-muted-foreground text-sm">{c.usage.totalLabel}</span>
        </div>
        {c.usage.bars.map((b) => (
          <Progress key={b.label} value={b.value}>
            <ProgressLabel>{b.label}</ProgressLabel>
            <ProgressValue />
          </Progress>
        ))}
      </CardContent>
    </Card>
  )
}

function Composer() {
  const c = useContent()
  const models = c.composer.models.map((m) => ({ label: m, value: m }))
  return (
    <Card data-card="composer">
      <CardHeader>
        <CardTitle>{c.composer.title}</CardTitle>
        <CardDescription>{c.composer.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <InputGroup>
          <InputGroupTextarea placeholder={c.composer.placeholder} className="min-h-20" />
          <InputGroupAddon align="block-end">
            <InputGroupButton variant="ghost" size="icon-sm" aria-label={c.composer.attach}>
              <PaperclipIcon />
            </InputGroupButton>
            <Select items={models} defaultValue={models[0]?.value}>
              <SelectTrigger
                size="sm"
                aria-label={c.composer.model}
                className="border-0 bg-transparent shadow-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {models.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <InputGroupButton variant="default" size="icon-sm" className="ml-auto" aria-label={c.composer.send}>
              <ArrowUpIcon />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <p className="text-muted-foreground mt-2 text-xs">
          <Kbd>⏎</Kbd> {c.composer.hintSend} · <Kbd>⇧⏎</Kbd> {c.composer.hintNewline}
        </p>
      </CardContent>
    </Card>
  )
}

function Machines() {
  const c = useContent()
  return (
    <Card data-card="machines">
      <CardHeader>
        <CardTitle>{c.machines.title}</CardTitle>
        <CardDescription>{c.machines.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-1">
          {c.machines.items.map((m) => (
            <Item key={m.name} size="sm" className="px-2">
              <ItemMedia variant="icon">{m.local ? <CpuIcon /> : <ServerIcon />}</ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="w-full">
                  <span className="truncate" title={m.name}>
                    {m.name}
                  </span>
                </ItemTitle>
                <ItemDescription className="truncate" title={m.meta}>
                  {m.meta}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant={m.online ? "secondary" : "outline"}>
                  {m.online ? <span aria-hidden className="bg-success size-1.5 rounded-full" /> : null}
                  {m.status}
                </Badge>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}

function Permissions() {
  const c = useContent()
  return (
    <Card data-card="permissions">
      <CardHeader>
        <CardTitle>{c.permissions.title}</CardTitle>
        <CardDescription>{c.permissions.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-4">
          {c.permissions.items.map((p, i) => (
            <Field key={p.label} orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`perm-${i}`}>{p.label}</FieldLabel>
                <FieldDescription>{p.description}</FieldDescription>
              </FieldContent>
              <Switch id={`perm-${i}`} defaultChecked={p.on} />
            </Field>
          ))}
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

function NoWorkbench() {
  const c = useContent()
  return (
    <Card data-card="empty">
      <CardContent>
        <Empty className="py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderGit2Icon />
            </EmptyMedia>
            <EmptyTitle>{c.empty.title}</EmptyTitle>
            <EmptyDescription>{c.empty.description}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm">
              <BotIcon />
              {c.empty.action}
            </Button>
          </EmptyContent>
        </Empty>
      </CardContent>
    </Card>
  )
}

function useContent() {
  const { lang, worst } = usePrefs()
  return content(lang, worst)
}

export function HomeCards() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-cards>
      <div className="flex min-w-0 flex-col gap-4">
        <Sessions />
        <Usage />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <Approval />
        <Composer />
        <NoWorkbench />
      </div>
      <div className="flex min-w-0 flex-col gap-4 md:col-span-2 xl:col-span-1">
        <Machines />
        <Permissions />
      </div>
    </div>
  )
}
