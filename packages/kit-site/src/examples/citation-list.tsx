import { Citation, CitationContent, CitationSource, CitationTitle, CitationTrigger } from "@prismshadow/penguin-kit"

const sources = [
  { href: "https://base-ui.com/react/components/popover", title: "Popover - Base UI" },
  { href: "https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/", title: "Disclosure pattern - WAI-ARIA APG" },
  { href: "https://developer.mozilla.org/docs/Web/HTML/Element/cite", title: "<cite> - MDN" },
]

export function CitationList() {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground text-xs">Sources</span>
      {sources.map((source, i) => (
        <Citation key={source.href} index={i + 1} href={source.href}>
          <CitationTrigger className="align-baseline" />
          <CitationContent side="bottom">
            <CitationSource />
            <CitationTitle>{source.title}</CitationTitle>
          </CitationContent>
        </Citation>
      ))}
    </div>
  )
}
