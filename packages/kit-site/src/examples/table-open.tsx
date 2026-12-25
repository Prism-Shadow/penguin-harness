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

import { machines } from "../blocks/demo-data"

const rows = [
  { name: "This machine", sessions: machines.local.sessions },
  { name: "build-box-02", sessions: machines.buildBox.sessions },
  { name: "gpu-runner", sessions: machines.gpuRunner.sessions },
]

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
            {rows.map((machine) => (
              <TableRow key={machine.name}>
                <TableCell>
                  <TableRowButton>{machine.name}</TableRowButton>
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
