import {
  InfoPopover,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

import { models } from "../blocks/demo-data"

const rows = [
  { model: models.opus.name, tokens: "1.2M", cost: "$18.40" },
  { model: models.sonnet.name, tokens: "860K", cost: "$4.12" },
  { model: models.haiku.name, tokens: "310K", cost: "$0.46" },
]

export default function InfoPopoverTable() {
  return (
    <Table className="max-w-md">
      <TableHeader>
        <TableRow>
          <TableHead>Model</TableHead>
          <TableHead className="text-right">Tokens</TableHead>
          <TableHead className="text-right">
            <span className="inline-flex items-center gap-1">
              Cost
              <InfoPopover subject="Cost" align="end">
                Cached input is billed at a tenth of the input rate.
              </InfoPopover>
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.model}>
            <TableCell>{row.model}</TableCell>
            <TableCell className="text-right tabular-nums">{row.tokens}</TableCell>
            <TableCell className="text-right tabular-nums">{row.cost}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
