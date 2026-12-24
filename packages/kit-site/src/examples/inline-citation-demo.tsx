"use client"

import {
  Citation,
  CitationContent,
  CitationDescription,
  CitationSource,
  CitationTitle,
  CitationTrigger,
  InlineCode,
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

function Cite({ index, source }: { index: number; source: Source }) {
  return (
    <Citation index={index} href={source.url}>
      <CitationTrigger />
      <CitationContent>
        <CitationSource />
        <CitationTitle>{source.title}</CitationTitle>
        <CitationDescription>{source.description}</CitationDescription>
      </CitationContent>
    </Citation>
  )
}

export function InlineCitationDemo() {
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-3 py-6 text-sm leading-relaxed">
      <p>
        Every turn of a session sends its system prompt, tools and history
        again, so most of each request matches the one before. Prompt caching
        reuses that shared prefix instead of reading it again.{" "}
        <Cite index={1} source={sources.claude} />
      </p>
      <p>
        Claude models cache up to a{" "}
        <InlineCode>cache_control</InlineCode> breakpoint you place
        in the request. <Cite index={1} source={sources.claude} /> GPT-5 caches a long
        prompt’s prefix on its own, with nothing to set.{" "}
        <Cite index={2} source={sources.openai} />
      </p>
      <p>
        Gemini calls it context caching, and caches either on its own or when
        you ask it to. <Cite index={3} source={sources.gemini} />
      </p>
    </div>
  )
}
