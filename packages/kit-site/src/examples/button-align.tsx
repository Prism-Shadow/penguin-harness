import { Button } from "@prismshadow/penguin-kit"

const questions = ["Which tests failed last night, and why?", "Sum up the changes since the release and name the ones that touch the sign-in page"]

export default function ButtonAlign() {
  return (
    <div className="flex w-full max-w-72 flex-col gap-2">
      {questions.map((question) => (
        <Button key={question} variant="outline" align="start">
          {question}
        </Button>
      ))}
    </div>
  )
}
