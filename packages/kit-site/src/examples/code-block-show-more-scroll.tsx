"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"

import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  useHighlightedCode,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const code = `"use client"

import * as React from "react"

import {
  Badge,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@prismshadow/penguin-kit"

type Session = {
  id: string
  title: string
  machine: string
  status: "running" | "waiting" | "done"
}

const statusLabel = {
  running: "Running",
  waiting: "Needs approval",
  done: "Done",
}

export function SessionList({ sessions }: { sessions: Session[] }) {
  const [selected, setSelected] = React.useState<string>()
  const waiting = sessions.filter((session) => session.status === "waiting")

  return (
    <ItemGroup>
      {waiting.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {waiting.length} waiting for you
        </p>
      )}
      {sessions.map((session) => (
        <Item
          key={session.id}
          render={<button type="button" aria-pressed={session.id === selected} />}
          onClick={() => setSelected(session.id)}
        >
          <ItemContent>
            <ItemTitle>{session.title}</ItemTitle>
            <ItemDescription>{session.machine}</ItemDescription>
          </ItemContent>
          <Badge variant="outline">{statusLabel[session.status]}</Badge>
        </Item>
      ))}
    </ItemGroup>
  )
}`

export function CodeBlockShowMoreScroll() {
  const [expanded, setExpanded] = React.useState(false)
  const lines = useHighlightedCode(code, "tsx")
  const id = React.useId()

  return (
    <div className="w-full max-w-md">
      <CodeBlock>
        <CodeBlockHeader>
          <CodeBlockTitle>{sessions.fixFlaky.files![0].path}</CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={code} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent
          id={id}
          lineNumbers
          className={
            expanded
              ? "max-h-96 scroll-fade-y"
              : "max-h-64 scroll-fade-y overflow-y-hidden"
          }
        >
          {lines.map((line, index) => (
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
        <CodeBlockFooter className="justify-center">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDownIcon className="motion-chevron in-aria-expanded:rotate-180" />
            {expanded ? "Show less" : "Show more"}
          </Button>
        </CodeBlockFooter>
      </CodeBlock>
    </div>
  )
}
