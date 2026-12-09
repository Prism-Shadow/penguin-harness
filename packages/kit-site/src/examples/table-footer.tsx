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

const sessions = [
  { title: "Refactor settings forms", model: "Claude Opus 5.5", status: "Running", cost: "$1.24" },
  { title: "Fix flaky e2e test", model: "Claude Sonnet 5", status: "Done", cost: "$0.38" },
  { title: "Upgrade Base UI", model: "GPT-5", status: "Done", cost: "$0.92" },
  { title: "Write release notes", model: "Claude Haiku 5.5", status: "Done", cost: "$0.11" },
  { title: "Migrate the docs site", model: "Claude Opus 5.5", status: "Failed", cost: "$2.06" },
  { title: "Add retry to the export worker", model: "Claude Sonnet 5", status: "Waiting", cost: "$0.47" },
  { title: "Review the auth middleware", model: "GPT-5", status: "Done", cost: "$0.65" },
]

export function TableFooterExample() {
  return (
    <Table>
      <TableCaption>Sessions this week</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Session</TableHead>
          <TableHead>Model</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Cost</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sessions.slice(0, 3).map((session) => (
          <TableRow key={session.title}>
            <TableCell className="font-medium">{session.title}</TableCell>
            <TableCell>{session.model}</TableCell>
            <TableCell>{session.status}</TableCell>
            <TableCell className="text-right tabular-nums">{session.cost}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={3}>Total</TableCell>
          <TableCell className="text-right tabular-nums">$2.54</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}
