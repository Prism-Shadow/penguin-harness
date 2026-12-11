import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

import { models, sessionCost, sessions as data, usd } from "../blocks/demo-data"

// Five recent sessions, newest first.
const sessions = [
  { title: "Fix flaky e2e in session list", model: models.sonnet.name, status: "Waiting", cost: sessionCost(data.fixFlaky) },
  { title: "Migrate settings forms to Field", model: models.opus.name, status: "Running", cost: sessionCost(data.migrate) },
  { title: "Draft release notes for 0.3", model: models.haiku.name, status: "Done", cost: sessionCost(data.releaseNotes) },
  { title: "Audit theme-pack importer", model: models.opus.name, status: "Done", cost: sessionCost(data.auditImporter) },
  { title: "Bump Base UI to 1.6", model: models.sonnet.name, status: "Failed", cost: sessionCost(data.bumpBaseUi) },
]

export function TableDemo() {
  return (
    <Table>
      <TableCaption>Recent sessions</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Session</TableHead>
          {/* On a phone the model gives way, so status and cost fit without scrolling. */}
          <TableHead className="hidden sm:table-cell">Model</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Cost</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sessions.map((session) => (
          <TableRow key={session.title}>
            <TableCell className="font-medium max-sm:whitespace-normal">{session.title}</TableCell>
            <TableCell className="hidden sm:table-cell">{session.model}</TableCell>
            <TableCell>{session.status}</TableCell>
            <TableCell className="text-right tabular-nums">{usd(session.cost)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={2}>Total</TableCell>
          <TableCell className="hidden sm:table-cell" />
          <TableCell className="text-right tabular-nums">{usd(sessions.reduce((sum, s) => sum + s.cost, 0))}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}
