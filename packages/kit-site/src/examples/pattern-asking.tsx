"use client"

import * as React from "react"

import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@prismshadow/penguin-kit"

const items = [{ name: "database" }] as const

// One question in the conversation: why it blocks, the likely answer first, room for another, and
// a Skip that says what the agent will do.
export function PatternAsking() {
  const [answer, setAnswer] = React.useState<string | null>(null)

  if (answer) return <p className="text-sm">Answered: {answer}</p>

  return (
    <Questionnaire
      items={items}
      defaultItem="database"
      shortcuts="numbers"
      className="max-w-md rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        const value = new FormData(event.currentTarget).get("database")
        setAnswer(typeof value === "string" && value ? value : "Postgres")
      }}
    >
      <QuestionnaireItem name="database">
        <QuestionnaireTitle>Which database should the migration run on?</QuestionnaireTitle>
        <QuestionnaireDescription>
          <code className="font-mono">DATABASE_URL</code> isn’t set, so I can’t tell.
        </QuestionnaireDescription>
        <QuestionnaireChoices>
          <QuestionnaireChoice value="Postgres">
            Postgres
            <QuestionnaireChoiceDescription>As in docker-compose.yml</QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
          <QuestionnaireChoice value="SQLite">
            SQLite
            <QuestionnaireChoiceDescription>Only for local runs</QuestionnaireChoiceDescription>
          </QuestionnaireChoice>
          <QuestionnaireInput aria-label="Another database" placeholder="Something else…" />
        </QuestionnaireChoices>
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnaireSkip onClick={() => setAnswer("Postgres")}>Skip, use Postgres</QuestionnaireSkip>
        <QuestionnaireSubmit>Continue</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  )
}
