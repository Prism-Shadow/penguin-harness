import {
  Citation,
  CitationContent,
  CitationQuote,
  CitationSource,
  CitationTrigger,
} from "@prismshadow/penguin-kit"

export function CitationDemo() {
  return (
    <p className="max-w-md text-[15px] leading-7">
      Mark the update as a transition so typing stays responsive
      <Citation>
        <CitationTrigger href="https://react.dev/reference/react/useTransition">1</CitationTrigger>
        <CitationContent>
          <CitationSource
            href="https://react.dev/reference/react/useTransition"
            title="useTransition – React"
          />
          <CitationQuote>
            useTransition is a React Hook that lets you render a part of the UI in the background.
          </CitationQuote>
        </CitationContent>
      </Citation>
      .
    </p>
  )
}
