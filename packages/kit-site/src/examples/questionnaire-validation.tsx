"use client"

import * as React from "react"
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSubmit,
  QuestionnaireTitle,
  toast,
} from "@prismshadow/penguin-kit"

const items = [
  { name: "detail", required: true },
  { name: "audience", required: true },
] as const

type Answers = {
  detail: "summary" | "complete"
  audience: "team" | "public"
}
type QuestionnaireItemName = keyof Answers
type QuestionnaireErrors = Partial<Record<QuestionnaireItemName, string>>

// Any schema library works here (Zod, Valibot). This one is written out so the rule is visible:
// both answers are required, and a public answer has to be the complete one.
function validate(
  values: Record<string, FormDataEntryValue>
): { success: true; data: Answers } | { success: false; errors: QuestionnaireErrors } {
  const errors: QuestionnaireErrors = {}
  const detail = values.detail
  const audience = values.audience

  if (detail !== "summary" && detail !== "complete") {
    errors.detail = "Choose how much detail the agent should include."
  }
  if (audience !== "team" && audience !== "public") {
    errors.audience = "Choose who will read the answer."
  }
  if (audience === "public" && detail === "summary") {
    errors.detail = "Public answers need enough context. Choose a complete answer."
  }

  if (Object.keys(errors).length > 0) return { success: false, errors }
  return { success: true, data: { detail, audience } as Answers }
}

function ValidationProgress() {
  return (
    <QuestionnaireProgress
      className="min-w-0"
      render={(props, state) => (
        <div {...props}>
          {state.current} / {state.total}
        </div>
      )}
    />
  )
}

export function QuestionnaireValidation() {
  const [item, setItem] = React.useState("detail")
  const [errors, setErrors] = React.useState<QuestionnaireErrors>({})

  function clearError(name: QuestionnaireItemName) {
    setErrors((currentErrors) => {
      if (!currentErrors[name]) {
        return currentErrors
      }

      const nextErrors = { ...currentErrors }
      delete nextErrors[name]
      return nextErrors
    })
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const result = validate(Object.fromEntries(new FormData(event.currentTarget)))

    if (result.success) {
      setErrors({})
      toast("Agent response configured", {
        description: `Detail: ${result.data.detail}. Audience: ${result.data.audience}.`,
      })
      return
    }

    setErrors(result.errors)

    // Go back to the first item that failed.
    const firstInvalidItem = items.find((entry) => result.errors[entry.name])?.name
    if (firstInvalidItem) setItem(firstInvalidItem)
  }

  return (
    <Questionnaire
      className="mx-auto max-w-md"
      item={item}
      items={items}
      onItemChange={setItem}
      onSubmit={handleSubmit}
    >
      <Card className="w-full">
        <QuestionnaireItem
          invalid={Boolean(errors.detail)}
          name="detail"
          required
        >
          <CardHeader>
            <QuestionnaireTitle>
              How much detail should the answer include?
            </QuestionnaireTitle>
            <QuestionnaireDescription>
              Choose the response depth.
            </QuestionnaireDescription>
            <CardAction>
              <ValidationProgress />
            </CardAction>
          </CardHeader>
          <CardContent>
            <QuestionnaireChoices>
              <QuestionnaireChoice
                value="summary"
                onChange={() => clearError("detail")}
              >
                Concise summary
              </QuestionnaireChoice>
              <QuestionnaireChoice
                value="complete"
                onChange={() => clearError("detail")}
              >
                Complete answer
              </QuestionnaireChoice>
            </QuestionnaireChoices>
            <QuestionnaireError>{errors.detail}</QuestionnaireError>
          </CardContent>
        </QuestionnaireItem>

        <QuestionnaireItem
          invalid={Boolean(errors.audience)}
          name="audience"
          required
        >
          <CardHeader>
            <QuestionnaireTitle>Who will read the answer?</QuestionnaireTitle>
            <QuestionnaireDescription>
              Public answers require complete context.
            </QuestionnaireDescription>
            <CardAction>
              <ValidationProgress />
            </CardAction>
          </CardHeader>
          <CardContent>
            <QuestionnaireChoices>
              <QuestionnaireChoice
                value="team"
                onChange={() => clearError("audience")}
              >
                My team
              </QuestionnaireChoice>
              <QuestionnaireChoice
                value="public"
                onChange={() => clearError("audience")}
              >
                Public audience
              </QuestionnaireChoice>
            </QuestionnaireChoices>
            <QuestionnaireError>{errors.audience}</QuestionnaireError>
          </CardContent>
        </QuestionnaireItem>

        <CardFooter>
          <QuestionnaireActions>
            <QuestionnairePrevious />
            <QuestionnaireNext>Next</QuestionnaireNext>
            <QuestionnaireSubmit>Validate answers</QuestionnaireSubmit>
          </QuestionnaireActions>
        </CardFooter>
      </Card>
    </Questionnaire>
  )
}
