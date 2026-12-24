import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@prismshadow/penguin-kit"

const RUNS = [
  { task: "Sort the inbox", time: "2 min" },
  { task: "Weekly report", time: "14 min" },
  { task: "Rename the photos", time: "6 min" },
]

export default function CardFlush() {
  return (
    <Card flush className="w-full max-w-sm">
      <CardHeader className="border-b">
        <CardTitle>Runs today</CardTitle>
        <CardDescription>All three are finished.</CardDescription>
      </CardHeader>
      <Table>
        <TableBody>
          {RUNS.map(({ task, time }) => (
            <TableRow key={task}>
              <TableCell>{task}</TableCell>
              <TableCell className="text-end text-muted-foreground">{time}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}
