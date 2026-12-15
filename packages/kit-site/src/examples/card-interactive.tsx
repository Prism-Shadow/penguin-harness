import { Card, CardDescription, CardHeader, CardTitle } from "@prismshadow/penguin-kit"

const starts = [
  { title: "Review the open pull request", description: "Read the diff, run the tests and leave comments." },
  { title: "Triage new issues", description: "Label, deduplicate and answer what can be answered." },
]

export function CardInteractive() {
  return (
    <div className="mx-auto grid w-full max-w-xl gap-4 sm:grid-cols-2">
      {starts.map((start) => (
        <Card key={start.title} size="sm" interactive>
          <CardHeader>
            <CardTitle>
              <a href="#" className="outline-none after:absolute after:inset-0" onClick={(event) => event.preventDefault()}>
                {start.title}
              </a>
            </CardTitle>
            <CardDescription>{start.description}</CardDescription>
          </CardHeader>
        </Card>
      ))}
    </div>
  )
}
