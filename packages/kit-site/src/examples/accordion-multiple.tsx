import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"

import { weeklyBudget } from "../blocks/demo-data"

const items = [
  {
    value: "notifications",
    trigger: "Notifications",
    content:
      "Get a notification when a session finishes, fails or waits for an approval.",
  },
  {
    value: "approvals",
    trigger: "Approvals",
    content:
      "Choose which tools run without asking. Shell commands, file writes and network access each have their own setting.",
  },
  {
    value: "budget",
    trigger: "Budget",
    content:
      `Set a weekly limit, $${weeklyBudget.limit} to start with. Sessions stop when the limit is reached.`,
  },
]

export function AccordionMultiple() {
  return (
    <Accordion multiple className="max-w-lg" defaultValue={["notifications", "approvals"]}>
      {items.map((item) => (
        <AccordionItem key={item.value} value={item.value}>
          <AccordionTrigger>{item.trigger}</AccordionTrigger>
          <AccordionContent>{item.content}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
