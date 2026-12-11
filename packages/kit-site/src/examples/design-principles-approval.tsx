"use client"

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
  StatusIcon,
} from "@prismshadow/penguin-kit"

/** A numbered pin on the thing it marks; the number is the principle it shows, listed under the
 *  stages. */
function Pin({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`bg-foreground text-background grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-medium tabular-nums ${className}`}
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
            <ItemTitle>Migrate settings forms to Field</ItemTitle>
            <ItemDescription>Running · 14 min</ItemDescription>
          </ItemContent>
        </Item>
        <ItemSeparator />
        <div className="flex flex-col gap-3 pb-3">
          <div className="relative">
            <Item size="sm">
              <ItemMedia variant="icon">
                <StatusIcon status="pending" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>Fix flaky e2e in session list</ItemTitle>
                <ItemDescription>Wants to run a command</ItemDescription>
              </ItemContent>
            </Item>
            <Pin n={1} className="absolute top-1/2 right-3 -translate-y-1/2" />
          </div>
          <div className="flex flex-col gap-3 px-3">
            <CodeBlock size="sm" className="rounded-xl">
              <CodeBlockContent wrap>git push origin fix/session-list</CodeBlockContent>
            </CodeBlock>
            <div className="flex items-center justify-end gap-2">
              <Pin n={2} className="me-auto" />
              <Button variant="outline">Deny</Button>
              <Button>Allow once</Button>
            </div>
          </div>
        </div>
        <ItemSeparator />
        <Item size="sm">
          <ItemMedia variant="icon">
            <StatusIcon status="success" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Draft release notes for 0.3</ItemTitle>
            <ItemDescription>Done · 10:16</ItemDescription>
          </ItemContent>
        </Item>
      </div>
      {/* 3 is the card itself: its edge and radius, so the pin sits on the corner. */}
      <Pin n={3} className="absolute -top-2 -right-2" />
    </div>
  )
}
