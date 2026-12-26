import { Markdown } from "@prismshadow/penguin-kit"

const citations = [
  {
    url: "https://react.dev/reference/react/useTransition",
    title: "useTransition – React",
    summary: "useTransition is a React Hook that lets you render a part of the UI in the background.",
  },
  {
    url: "https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API",
    title: "CSS Custom Highlight API",
  },
]

const source = `Mark the update as a transition so typing stays responsive [1]. To paint search hits without touching the DOM, register ranges with the Custom Highlight API [2].`

export function MarkdownCitations() {
  return (
    <Markdown className="w-full max-w-xl" citations={citations}>
      {source}
    </Markdown>
  )
}
