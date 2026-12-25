import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from "@prismshadow/penguin-kit"

export default function TextareaSmall() {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Input</TableHead>
          <TableHead>Expected</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>
            <Textarea size="sm" aria-label="Input 1" defaultValue="2 + 2" />
          </TableCell>
          <TableCell>
            <Textarea size="sm" aria-label="Expected 1" defaultValue="4" />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  )
}
