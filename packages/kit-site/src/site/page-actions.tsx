import * as React from "react"
import { Link } from "react-router"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, CopyIcon, FileTextIcon } from "lucide-react"
import {
  Button,
  ButtonGroup,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ModelSelectorLogo,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
} from "@prismshadow/penguin-kit"

import { brandMark } from "./brand-mark"
import { usePrefs } from "./prefs"
import { strings } from "./strings"
import { useCopy } from "./use-copy"

const base = import.meta.env.BASE_URL.replace(/\/$/, "")

/** What the "Open in …" links ask, in the reader's language: it names the page's Markdown. */
const askPrompt = {
  en: (url: string) =>
    `I’m looking at this Penguin Kit documentation: ${url}\nHelp me understand how to use it. Be ready to explain concepts, give examples, or help debug based on it.`,
  zh: (url: string) => `我在看 Penguin Kit 的这页文档：${url}\n请帮我弄懂怎么用。我可能会请你解释概念、举例，或者照着它排查问题。请用中文回答。`,
}

/**
 * What the row over a page does with it: "Copy page" (the page as Markdown, examples inline) with a
 * menu for viewing that Markdown or handing it to a chat assistant, then previous / next arrows.
 * `route` is the page's path; its Markdown is `<route>.md` (scripts/lib/agent-docs.mjs), or
 * `<route>.zh.md` for a page with a Chinese version read in Chinese.
 */
export function PageActions({
  route,
  zh,
  agentText,
  forAgents,
  prev,
  next,
}: {
  route: string
  /** The page has a Chinese Markdown variant. */
  zh?: boolean
  /**
   * A Design page's own text as agents read it (its DESIGN.md sections, in English whatever the
   * site language): the main button becomes "Copy for agents" and copies that instead of the page.
   */
  agentText?: string
  /** Label the button "Copy for agents" even without `agentText`: every Design page says it. */
  forAgents?: boolean
  prev?: { to: string; title: string }
  next?: { to: string; title: string }
}) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const { copied, copy } = useCopy()
  const md = `${base}${route}${lang === "zh" && zh ? ".zh" : ""}.md`
  const absolute = typeof location === "undefined" ? md : new URL(md, location.origin).href

  const load = () =>
    fetch(md).then((r) => {
      if (!r.ok) throw new Error(`${md}: ${r.status}`)
      return r.text()
    })

  return (
    <div className="flex shrink-0 items-center gap-1" data-page-actions>
      {/* The button's own label change is not announced while it has focus; this region is. */}
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? t.copied : ""}
      </span>
      {/* Below sm only the arrows stay: the row has the page's name in it too. */}
      <ButtonGroup className="hidden sm:flex">
        <Button variant="ghost" size="sm" onClick={() => copy(agentText ?? load())} title={agentText ? t.copyForAgentsHint : undefined}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? t.copied : agentText || forAgents ? t.copyForAgents : t.copyPage}
        </Button>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.pageActions} />} />}
            >
              <ChevronDownIcon />
            </TooltipTrigger>
            <TooltipContent>{t.pageActions}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem render={<a href={md} target="_blank" rel="noreferrer" />}>
              <FileTextIcon />
              {t.viewMarkdown}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <a
                  href={`https://chatgpt.com/?hints=search&q=${encodeURIComponent(askPrompt[lang](absolute))}`}
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              {brandMark("openai")}
              {t.openIn("ChatGPT")}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <a href={`https://claude.ai/new?q=${encodeURIComponent(askPrompt[lang](absolute))}`} target="_blank" rel="noreferrer" />
              }
            >
              <ModelSelectorLogo provider="Claude">{brandMark("Claude")}</ModelSelectorLogo>
              {t.openIn("Claude")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
      <PagerArrow to={prev?.to} title={prev?.title} label={t.previous}>
        <ArrowLeftIcon />
      </PagerArrow>
      <PagerArrow to={next?.to} title={next?.title} label={t.next}>
        <ArrowRightIcon />
      </PagerArrow>
    </div>
  )
}

function PagerArrow({ to, title, label, children }: { to?: string; title?: string; label: string; children: React.ReactNode }) {
  const { lang } = usePrefs()
  // The tooltip reads the same as the accessible name; Chinese joins with the full-width colon.
  const name = lang === "zh" ? `${label}：${title}` : `${label}: ${title}`
  if (!to) {
    return (
      <Button variant="ghost" size="icon-sm" disabled aria-label={label}>
        {children}
      </Button>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Link to={to} aria-label={name} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  )
}


