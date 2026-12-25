import {
  InsetGroup,
  InsetGroupContent,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowButton,
} from "@prismshadow/penguin-kit"

import { machineName, machines } from "../blocks/demo-data"

export default function TableOpen() {
  return (
    <InsetGroup className="w-full max-w-lg">
      <InsetGroupContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Machine</TableHead>
              <TableHead className="text-right">Chats</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Object.values(machines).map((machine) => (
              <TableRow key={machine.address}>
                <TableCell>
                  <TableRowButton>{machineName(machine, "en")}</TableRowButton>
                </TableCell>
                <TableCell className="text-right tabular-nums">{machine.sessions}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </InsetGroupContent>
    </InsetGroup>
  )
}
