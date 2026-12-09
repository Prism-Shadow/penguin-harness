import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"

export default function AccordionDisabled() {
  return (
    <Accordion className="w-full">
      <AccordionItem value="item-1">
        <AccordionTrigger>Can I see a session's past runs?</AccordionTrigger>
        <AccordionContent>
          Yes. Open the session and choose History to see every run, its
          model and its cost.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="item-2" disabled>
        <AccordionTrigger>Shared sessions</AccordionTrigger>
        <AccordionContent>
          Share a read-only link to a session with people outside your
          workspace.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="item-3">
        <AccordionTrigger>How do I rename a Project?</AccordionTrigger>
        <AccordionContent>
          Open the Project&apos;s settings and edit its name. Sessions keep
          their history.
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
