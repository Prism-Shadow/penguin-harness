import * as React from "react"
import { Link } from "react-router"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, CopyIcon, FileTextIcon } from "lucide-react"
import {
  Button,
  ButtonGroup,
  ButtonGroupSeparator,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
} from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { strings } from "./strings"

const base = import.meta.env.BASE_URL.replace(/\/$/, "")

/** The prompt ui.shadcn.com puts in its "Open in …" links, naming the page's Markdown. */
function askPrompt(url: string) {
  return `I'm looking at this Penguin Kit documentation: ${url}\nHelp me understand how to use it. Be ready to explain concepts, give examples, or help debug based on it.`
}

/**
 * ui.shadcn.com's page actions: "Copy page" (the page as Markdown, examples inline) with a menu
 * for viewing that Markdown or handing it to a chat assistant, then previous / next arrows.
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
  const [copied, setCopied] = React.useState(false)
  const md = `${base}${route}${lang === "zh" && zh ? ".zh" : ""}.md`
  const absolute = typeof location === "undefined" ? md : new URL(md, location.origin).href

  const copy = async () => {
    const text: string = agentText !== undefined ? agentText : await fetch(md).then((r) => r.text())
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="flex shrink-0 items-center gap-2" data-page-actions>
      {/* The button's own label change is not announced while it has focus; this region is. */}
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? t.copied : ""}
      </span>
      {/* Below sm only the arrows stay beside the h1, as on ui.shadcn.com: the 104px group would
          squeeze a long title ("Installation") under it on a phone. */}
      <ButtonGroup className="hidden sm:flex">
        <Button variant="secondary" size="sm" onClick={copy} title={agentText ? t.copyForAgentsHint : undefined}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? t.copied : agentText || forAgents ? t.copyForAgents : t.copyPage}
        </Button>
        <ButtonGroupSeparator />
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger
              render={<DropdownMenuTrigger render={<Button variant="secondary" size="icon-sm" aria-label={t.pageActions} />} />}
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
                  href={`https://chatgpt.com/?hints=search&q=${encodeURIComponent(askPrompt(absolute))}`}
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              <OpenAIMark />
              {t.openIn("ChatGPT")}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <a href={`https://claude.ai/new?q=${encodeURIComponent(askPrompt(absolute))}`} target="_blank" rel="noreferrer" />
              }
            >
              <ClaudeMark />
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

/** The arrows take the 10px of the joined Copy page group beside them, so the cluster has one radius. */
function PagerArrow({ to, title, label, children }: { to?: string; title?: string; label: string; children: React.ReactNode }) {
  const { lang } = usePrefs()
  // The tooltip reads the same as the accessible name; Chinese joins with the full-width colon.
  const name = lang === "zh" ? `${label}：${title}` : `${label}: ${title}`
  if (!to) {
    return (
      <Button variant="secondary" size="icon-sm" disabled aria-label={label} className="rounded-lg">
        {children}
      </Button>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Link to={to} aria-label={name} className={buttonVariants({ variant: "secondary", size: "icon-sm", className: "rounded-lg" })} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  )
}

function OpenAIMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.52 2.9A5.98 5.98 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07Zm-9.02 12.61a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5ZM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l.14.09 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06l-4.83 2.79a4.5 4.5 0 0 1-6.14-1.65ZM2.34 7.9a4.49 4.49 0 0 1 2.37-1.97v5.68a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.87Zm16.6 3.86-5.84-3.39 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.68a.79.79 0 0 0-.4-.66Zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66ZM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.08a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.8.8 0 0 0-.39.68Zm1.1-2.37 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5Z" />
    </svg>
  )
}

function ClaudeMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="m4.71 15.96 4.72-2.65.08-.23-.08-.13h-.23l-.79-.05-2.7-.07-2.34-.1-2.27-.12-.57-.12-.53-.7.05-.36.48-.32.69.06 1.52.1 2.28.16 1.65.1 2.45.25h.39l.05-.16-.13-.1-.1-.1-2.36-1.6-2.55-1.69-1.34-.97-.72-.5-.37-.46-.16-1.01.66-.72.88.06.23.06.89.69 1.9 1.47 2.49 1.83.36.3.15-.1.02-.07-.17-.27-1.35-2.44-1.44-2.48-.64-1.03-.17-.62a2.97 2.97 0 0 1-.1-.73l.74-1.01.41-.13.99.13.42.36.61 1.4 1 2.21 1.53 3 .45.89.24.82.09.25h.16v-.14l.13-1.69.23-2.07.23-2.67.08-.75.37-.9.74-.49.58.28.48.68-.07.44-.28 1.85-.56 2.9-.36 1.95h.21l.24-.24.98-1.3 1.65-2.07.73-.82.85-.9.55-.43h1.03l.76 1.13-.34 1.17-1.06 1.34-.88 1.14-1.26 1.7-.79 1.36.07.11.19-.02 2.86-.61 1.54-.28 1.84-.32.83.39.09.4-.33.81-1.97.48-2.31.47-3.44.81-.04.03.05.06 1.55.15.66.04h1.62l3.02.22.79.52.47.64-.08.49-1.21.62-1.64-.39-3.82-.91-1.31-.33h-.18v.11l1.09 1.07 2.01 1.81 2.51 2.34.13.58-.32.45-.34-.05-2.21-1.66-.85-.75-1.93-1.62h-.13v.17l.44.65 2.35 3.53.12 1.08-.17.35-.61.21-.67-.12-1.38-1.94-1.42-2.18-1.15-1.95-.14.08-.68 7.3-.32.37-.73.28-.61-.46-.32-.75.32-1.48.39-1.92.32-1.53.28-1.9.17-.63-.01-.04-.14.02-1.44 1.97-2.18 2.95-1.73 1.85-.42.16-.72-.37.07-.66.4-.59 2.39-3.04 1.44-1.88.93-1.09-.01-.16h-.05l-6.34 4.12-1.13.15-.49-.46.06-.75.23-.25 1.91-1.31Z" />
    </svg>
  )
}
