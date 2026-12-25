"use client"

import * as React from "react"
import { EllipsisIcon, HistoryIcon, LayersIcon } from "lucide-react"
import {
  Card,
  CardContent,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  FindBar,
  FindBarAction,
  FindBarControls,
  FindBarCount,
  FindBarExtra,
  FindBarInput,
  FindBarMatchCase,
  FindBarNext,
  FindBarPrevious,
  FindBarRow,
} from "@prismshadow/penguin-kit"

export function FindBarRowDemo() {
  const [query, setQuery] = React.useState("deploy")
  const [index, setIndex] = React.useState(0)
  const [matchCase, setMatchCase] = React.useState(false)
  const [everywhere, setEverywhere] = React.useState(false)
  const count = query === "" ? 0 : everywhere ? 12 : 4
  return (
    <Card className="w-full max-w-3xl min-w-64 resize-x overflow-auto">
      <CardContent>
        <FindBarRow>
          <FindBar
            query={query}
            onQueryChange={setQuery}
            index={index % Math.max(1, count)}
            count={count}
            onNext={() => setIndex((i) => i + 1)}
            onPrevious={() => setIndex((i) => i + count - 1)}
            matchCase={matchCase}
            onMatchCaseChange={setMatchCase}
          >
            <FindBarInput />
            <FindBarControls>
              <FindBarCount />
              <FindBarMatchCase fit="row" />
              <FindBarAction
                fit="row"
                active={everywhere}
                aria-label="Search everywhere"
                onClick={() => setEverywhere((on) => !on)}
              >
                <LayersIcon />
              </FindBarAction>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<FindBarAction fit="menu" active={matchCase || everywhere} aria-label="Options" onMouseDown={undefined} />}
                >
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuCheckboxItem checked={matchCase} onCheckedChange={setMatchCase}>
                    Match case
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem checked={everywhere} onCheckedChange={setEverywhere}>
                    Search everywhere
                  </DropdownMenuCheckboxItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <FindBarPrevious />
              <FindBarNext />
            </FindBarControls>
          </FindBar>
          <FindBarExtra icon={<HistoryIcon />}>
            Load earlier messages
          </FindBarExtra>
        </FindBarRow>
      </CardContent>
    </Card>
  )
}
