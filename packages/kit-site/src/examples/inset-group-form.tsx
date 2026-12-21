"use client"

import * as React from "react"

import {
  Button,
  Input,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFooter,
  InsetGroupFootnote,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const initial = { name: "Release bot", budget: "20" }

export function InsetGroupForm() {
  const [saved, setSaved] = React.useState(initial)
  const [draft, setDraft] = React.useState(initial)
  const dirty = draft.name !== saved.name || draft.budget !== saved.budget

  return (
    <InsetGroup className="w-full max-w-lg">
      <InsetGroupContent>
        <Item>
          <ItemContent>
            <ItemTitle id="form-name">Name</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Input
              aria-labelledby="form-name"
              className="w-44"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </ItemActions>
        </Item>
        <Item>
          <ItemContent>
            <ItemTitle id="form-budget">Daily budget (USD)</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Input
              aria-labelledby="form-budget"
              className="w-24 text-end tabular-nums"
              inputMode="decimal"
              value={draft.budget}
              onChange={(event) => setDraft({ ...draft, budget: event.target.value })}
            />
          </ItemActions>
        </Item>
        <InsetGroupFooter open={dirty}>
          <Button variant="outline" size="sm" onClick={() => setDraft(saved)}>
            Reset
          </Button>
          <Button size="sm" onClick={() => setSaved(draft)}>
            Save
          </Button>
        </InsetGroupFooter>
      </InsetGroupContent>
      <InsetGroupFootnote>The Agent stops for the day once it spends its budget.</InsetGroupFootnote>
    </InsetGroup>
  )
}
