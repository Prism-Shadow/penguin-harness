"use client"

import * as React from "react"

import { Checkbox } from "@prismshadow/penguin-kit"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

import { sessionCost, sessions, usd } from "../blocks/demo-data"

const tableData = [
  { session: sessions.fixFlaky, name: "Fix flaky e2e in session list", machine: "This Mac" },
  { session: sessions.migrate, name: "Migrate settings forms to Field", machine: "build-box-02" },
  { session: sessions.releaseNotes, name: "Draft release notes for 0.3", machine: "This Mac" },
  { session: sessions.bumpBaseUi, name: "Bump Base UI to 1.6", machine: "build-box-02" },
].map(({ session, ...row }) => ({ ...row, id: session.id, cost: usd(sessionCost(session)) }))

export function CheckboxInTable() {
  const [selectedRows, setSelectedRows] = React.useState<Set<string>>(
    new Set([sessions.fixFlaky.id])
  )

  const selectAll = selectedRows.size === tableData.length
  // Some rows, not all: the header box shows a dash, and a click on it selects every row.
  const selectSome = selectedRows.size > 0 && !selectAll

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedRows(new Set(tableData.map((row) => row.id)))
    } else {
      setSelectedRows(new Set())
    }
  }

  const handleSelectRow = (id: string, checked: boolean) => {
    const newSelected = new Set(selectedRows)
    if (checked) {
      newSelected.add(id)
    } else {
      newSelected.delete(id)
    }
    setSelectedRows(newSelected)
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-8">
            <Checkbox
              aria-label="Select all rows"
              id="select-all-checkbox"
              name="select-all-checkbox"
              checked={selectAll}
              indeterminate={selectSome}
              onCheckedChange={handleSelectAll}
            />
          </TableHead>
          <TableHead>Session</TableHead>
          <TableHead className="hidden sm:table-cell">Machine</TableHead>
          <TableHead className="text-right">Cost</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tableData.map((row) => (
          <TableRow
            key={row.id}
            data-state={selectedRows.has(row.id) ? "selected" : undefined}
          >
            <TableCell>
              <Checkbox
                aria-label={`Select ${row.name}`}
                id={`row-${row.id}-checkbox`}
                name={`row-${row.id}-checkbox`}
                checked={selectedRows.has(row.id)}
                onCheckedChange={(checked) =>
                  handleSelectRow(row.id, checked === true)
                }
              />
            </TableCell>
            <TableCell className="font-medium">{row.name}</TableCell>
            <TableCell className="hidden sm:table-cell">{row.machine}</TableCell>
            <TableCell className="text-right tabular-nums">{row.cost}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
