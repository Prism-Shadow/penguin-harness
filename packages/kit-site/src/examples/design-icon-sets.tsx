"use client"

// The other two sets in use: Kubai icons in PenguinHarness's sidebar (through NavIcon: destinations
// in colour, controls in line), and Simple Icons brand marks beside model names (through brandMark).
import {
  BotIcon,
  MessageCircleIcon,
  ServerIcon,
} from "kubai-icons-react"
import { ChevronDownIcon, PlusIcon } from "kubai-icons-react/line"

import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  ModelSelectorLogo,
} from "@prismshadow/penguin-kit"

import { brandMark } from "../site/brand-mark"
import { NavIcon } from "../site/nav-icon"

const nav = [
  { icon: MessageCircleIcon, label: "Chats", active: true },
  { icon: BotIcon, label: "Agents" },
  { icon: ServerIcon, label: "Machines" },
]

const models = [
  { provider: "Anthropic", name: "Claude Opus 5.5" },
  { provider: "Google", name: "Gemini 2.5 Pro" },
  { provider: "OpenAI", name: "GPT-5" },
]

export function DesignIconSets() {
  return (
    <div className="grid w-full max-w-md grid-cols-1 gap-6 sm:grid-cols-2">
      <figure className="flex flex-col gap-2">
        <Card size="sm">
          {/* Controls stay in Kubai's line style; only destinations take a colour. */}
          <CardHeader>
            <CardTitle>Workspace</CardTitle>
            <CardAction>
              <NavIcon icon={ChevronDownIcon} aria-hidden />
              <NavIcon icon={PlusIcon} aria-hidden />
            </CardAction>
          </CardHeader>
          <CardContent>
            <ItemGroup className="gap-0.5">
              {nav.map((item) => (
                <Item key={item.label} size="xs" selected={item.active}>
                  <ItemMedia variant="icon">
                    <NavIcon icon={item.icon} aria-hidden />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{item.label}</ItemTitle>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
          </CardContent>
        </Card>
        <figcaption className="text-muted-foreground text-xs">Kubai · PenguinHarness sidebar</figcaption>
      </figure>
      <figure className="flex flex-col gap-2">
        <Card size="sm">
          <CardContent>
            <ItemGroup className="gap-0.5">
              {models.map((m) => (
                <Item key={m.provider} size="xs">
                  <ItemMedia>
                    <ModelSelectorLogo provider={m.provider}>{brandMark(m.provider)}</ModelSelectorLogo>
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{m.name}</ItemTitle>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
          </CardContent>
        </Card>
        <figcaption className="text-muted-foreground text-xs">Simple Icons · brand marks</figcaption>
      </figure>
    </div>
  )
}
