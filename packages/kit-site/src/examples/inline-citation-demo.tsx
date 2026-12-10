"use client"

import { Button } from "@prismshadow/penguin-kit"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@prismshadow/penguin-kit"

type Source = {
  url: string
  title: string
  description: string
}

// Each provider's docs on caching a prompt, for the models a session can pick.
const sources = {
  claude: {
    url: "https://docs.claude.com/en/docs/build-with-claude/prompt-caching",
    title: "Prompt caching",
    description: "Cache a prompt prefix up to a breakpoint you set.",
  },
  openai: {
    url: "https://platform.openai.com/docs/guides/prompt-caching",
    title: "Prompt caching",
    description: "Long prompts reuse a cached prefix with nothing to set.",
  },
  gemini: {
    url: "https://ai.google.dev/gemini-api/docs/caching",
    title: "Context caching",
    description: "Implicit and explicit caching for Gemini models.",
  },
} satisfies Record<string, Source>

function hostname(url: string) {
  return new URL(url).hostname.replace(/^www\./, "")
}

function Citation({ source }: { source: Source }) {
  const host = hostname(source.url)

  return (
    <HoverCard>
      <HoverCardTrigger
        render={<Button variant="secondary" size="xs" />}
      >
        {host}
      </HoverCardTrigger>
      <HoverCardContent className="flex w-64 flex-col gap-1">
        <div className="font-medium">{source.title}</div>
        <p className="text-muted-foreground">{source.description}</p>
        <a
          href={source.url}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        >
          {host}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </HoverCardContent>
    </HoverCard>
  )
}

export function InlineCitationDemo() {
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-3 py-6 text-sm leading-relaxed">
      <p>
        Every turn of a session sends its system prompt, tools and history
        again, so most of each request matches the one before. Prompt caching
        reuses that shared prefix instead of reading it again.{" "}
        <Citation source={sources.claude} />
      </p>
      <p>
        Claude models cache up to a{" "}
        <code className="font-mono">cache_control</code> breakpoint you place
        in the request. <Citation source={sources.claude} /> GPT-5 caches a long
        prompt’s prefix on its own, with nothing to set.{" "}
        <Citation source={sources.openai} />
      </p>
      <p>
        Gemini calls it context caching, and caches either on its own or when
        you ask it to. <Citation source={sources.gemini} />
      </p>
    </div>
  )
}
