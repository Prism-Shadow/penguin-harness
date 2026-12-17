import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"

const items = [
  {
    value: "item-1",
    trigger: "How do I add a machine?",
    content:
      "Open Machines, choose Add machine and run the install command it shows on that machine. The command works for 10 minutes.",
  },
  {
    value: "item-2",
    trigger: "Can I change the model mid-session?",
    content:
      "Yes. The next message uses the new model. Earlier messages keep the model that wrote them.",
  },
  {
    value: "item-3",
    trigger: "Where do a run’s files go?",
    content:
      "Into the Project’s folder on the machine that ran it. The session lists every file it changed.",
  },
]

export function AccordionBasic() {
  return (
    <Accordion defaultValue={["item-1"]} className="max-w-lg">
      {items.map((item) => (
        <AccordionItem key={item.value} value={item.value}>
          <AccordionTrigger>{item.trigger}</AccordionTrigger>
          <AccordionContent>{item.content}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
