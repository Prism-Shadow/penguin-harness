import {
  Badge,
  Card,
  CardHeader,
  CardTitle,
  PageFrame,
  PageFrameBleed,
  PageHeader,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"

const columns = [
  { title: "Backlog", tickets: ["Rotate the deploy keys", "Archive old channels"] },
  { title: "In progress", tickets: ["Ship the weekly digest", "Retry failed webhooks"] },
  { title: "In review", tickets: ["Translate the onboarding tour"] },
  { title: "Done", tickets: ["Pin the release branch", "Close the stale tickets"] },
]

export default function PageFrameBleedDemo() {
  return (
    <div className="h-96 w-full max-w-3xl overflow-hidden rounded-xl border">
      <PageFrame>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>Tickets</PageHeaderTitle>
            <PageHeaderDescription>7 tickets</PageHeaderDescription>
          </PageHeaderContent>
        </PageHeader>
        {/* Runs out to the frame's edges and fades there; at rest the first column sits on the gutter. */}
        <PageFrameBleed aria-label="Ticket board">
          <div className="grid w-max grid-flow-col auto-cols-[14rem] gap-3">
            {columns.map((column) => (
              <section key={column.title} className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {column.title}
                  <Badge variant="secondary">{column.tickets.length}</Badge>
                </div>
                {column.tickets.map((ticket) => (
                  <Card key={ticket} size="sm">
                    <CardHeader>
                      <CardTitle>{ticket}</CardTitle>
                    </CardHeader>
                  </Card>
                ))}
              </section>
            ))}
          </div>
        </PageFrameBleed>
      </PageFrame>
    </div>
  )
}
