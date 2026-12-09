import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"

const items = [
  {
    value: "machines",
    trigger: "Which machines can run a session?",
    content:
      "Any machine you added that is online. A session stays on the machine it started on.",
  },
  {
    value: "keys",
    trigger: "Where are my API keys stored?",
    content:
      "In your system keychain on the machine you added them on. They never leave that machine.",
  },
  {
    value: "tools",
    trigger: "Can I add my own tools?",
    content:
      "Yes. Add an MCP server to a Project and its tools show up in every session there.",
  },
]

export default function AccordionBorders() {
  return (
    <Accordion
      className="max-w-lg rounded-lg border"
      defaultValue={["machines"]}
    >
      {items.map((item) => (
        <AccordionItem
          key={item.value}
          value={item.value}
          className="border-b px-4 last:border-b-0"
        >
          <AccordionTrigger>{item.trigger}</AccordionTrigger>
          <AccordionContent>{item.content}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
