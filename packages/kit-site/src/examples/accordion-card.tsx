import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"

import { weeklyBudget } from "../blocks/demo-data"

const items = [
  {
    value: "counts",
    trigger: "What counts toward the budget?",
    content:
      "Input and output tokens on every model, at each model’s own price. Cached input costs a tenth of the price.",
  },
  {
    value: "reset",
    trigger: "When does the budget reset?",
    content: `It doesn’t reset on a date. It counts the last seven days, up to $${weeklyBudget.limit} a week.`,
  },
  {
    value: "over",
    trigger: "Can a run go over the budget?",
    content:
      "No. A run that reaches the budget pauses and waits for you. Raise the budget or stop the run.",
  },
]

export default function AccordionCard() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Usage and budget</CardTitle>
      </CardHeader>
      <CardContent>
        <Accordion defaultValue={["counts"]}>
          {items.map((item) => (
            <AccordionItem key={item.value} value={item.value}>
              <AccordionTrigger>{item.trigger}</AccordionTrigger>
              <AccordionContent>{item.content}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </CardContent>
    </Card>
  )
}
