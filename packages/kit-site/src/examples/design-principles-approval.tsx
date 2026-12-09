"use client"

import { CircleAlertIcon, CircleCheckIcon } from "lucide-react"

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

/** A numbered pin in the margin; the number is the principle it shows. */
function Pin({ n, className }: { n: number; className: string }) {
  return (
    <span
      aria-hidden
      className={`bg-foreground text-background absolute grid size-4 place-items-center rounded-full text-[10px] font-medium tabular-nums ${className}`}
    >
      {n}
    </span>
  )
}

export function DesignPrinciplesApproval() {
  return (
    <div className="relative w-full max-w-md">
      <div className="rounded-xl border">
        <Item size="sm">
          <ItemContent>
            <ItemTitle>Nightly dependency audit</ItemTitle>
            <ItemDescription>Running · 2 min</ItemDescription>
          </ItemContent>
        </Item>
        <ItemSeparator />
        <div className="flex flex-col gap-3 pb-3">
          <div className="relative">
            <Item size="sm">
              <ItemMedia variant="icon">
                <CircleAlertIcon className="text-warning" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>Migrate the docs site</ItemTitle>
                <ItemDescription>Wants to run a command</ItemDescription>
              </ItemContent>
            </Item>
            <Pin n={1} className="top-1/2 -right-6 -translate-y-1/2" />
          </div>
          <div className="flex flex-col gap-3 px-3">
            <CodeBlock size="sm" className="rounded-xl">
              <CodeBlockContent wrap>pnpm build --filter docs</CodeBlockContent>
            </CodeBlock>
            <div className="relative flex justify-end gap-2">
              <Button variant="outline">Deny</Button>
              <Button>Allow once</Button>
              <Pin n={2} className="top-1/2 -right-9 -translate-y-1/2" />
            </div>
          </div>
        </div>
        <ItemSeparator />
        <Item size="sm">
          <ItemMedia variant="icon">
            <CircleCheckIcon className="text-success" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Update the changelog</ItemTitle>
            <ItemDescription>Done · 12:40</ItemDescription>
          </ItemContent>
        </Item>
      </div>
      {/* 3 is the card itself: its ring and radius, at the corner. */}
      <Pin n={3} className="bottom-0 -right-6 translate-y-1/2" />
    </div>
  )
}
