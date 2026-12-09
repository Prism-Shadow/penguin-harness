"use client"

import { CircleAlertIcon } from "lucide-react"

import {
  Button,
  CodeBlock,
  CodeBlockContent,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function DesignPrinciplesApproval() {
  return (
    <div className="w-full max-w-md rounded-xl border">
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Nightly dependency audit</ItemTitle>
          <ItemDescription>Running · 2 min</ItemDescription>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <div className="flex flex-col gap-3 pb-3">
        <Item size="sm">
          <ItemMedia variant="icon">
            <CircleAlertIcon className="text-warning" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Migrate the docs site</ItemTitle>
            <ItemDescription className="text-[color-mix(in_oklab,var(--warning)_70%,var(--foreground))]">
              Wants to run a command
            </ItemDescription>
          </ItemContent>
        </Item>
        <div className="flex flex-col gap-3 px-3">
          <CodeBlock size="sm">
            <CodeBlockContent wrap>pnpm build --filter docs</CodeBlockContent>
          </CodeBlock>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm">
              Deny
            </Button>
            <Button size="sm">Allow once</Button>
          </div>
        </div>
      </div>
    </div>
  )
}
