import { Citation, CitationContent, CitationSource, CitationTrigger } from "@prismshadow/penguin-kit"

export function CitationLabel() {
  return (
    <p className="max-w-md text-[15px] leading-7">
      The Custom Highlight API paints ranges without changing the DOM
      <Citation>
        <CitationTrigger href="https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API">
          mdn
        </CitationTrigger>
        <CitationContent>
          <CitationSource
            href="https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API"
            title="CSS Custom Highlight API"
          />
        </CitationContent>
      </Citation>
      .
    </p>
  )
}
