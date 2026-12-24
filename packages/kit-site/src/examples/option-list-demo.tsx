"use client"

import * as React from "react"
import {
  Card,
  CardHeader,
  CardTitle,
  OptionList,
  OptionListDescription,
  OptionListItem,
  OptionListTitle,
} from "@prismshadow/penguin-kit"
import { PencilLineIcon } from "lucide-react"

const answers = [
  { value: "file", title: "One file", description: "No server to run, fine for one machine." },
  { value: "server", title: "A database server", description: "Several machines can write at once." },
]

export function OptionListDemo() {
  const [picked, setPicked] = React.useState<readonly string[]>(["file"])
  return (
    <Card size="sm" className="w-full max-w-md pb-0">
      <CardHeader>
        <CardTitle id="store-question">Where should sessions be kept?</CardTitle>
      </CardHeader>
      <OptionList
        aria-labelledby="store-question"
        value={picked}
        onValueChange={(value) => value.length > 0 && setPicked(value)}
      >
        {answers.map((answer) => (
          <OptionListItem key={answer.value} value={answer.value}>
            <OptionListTitle>{answer.title}</OptionListTitle>
            <OptionListDescription>{answer.description}</OptionListDescription>
          </OptionListItem>
        ))}
        <OptionListItem value="other" icon={<PencilLineIcon />}>
          <OptionListTitle>Other…</OptionListTitle>
        </OptionListItem>
      </OptionList>
    </Card>
  )
}
