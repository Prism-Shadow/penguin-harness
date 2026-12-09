import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"

export default function AccordionDemo() {
  return (
    <Accordion defaultValue={["budget"]} className="max-w-lg">
      <AccordionItem value="budget">
        <AccordionTrigger>What counts toward the budget?</AccordionTrigger>
        <AccordionContent>
          Input and output tokens on every model, at each model&apos;s own
          price. Cached input costs a tenth of the price.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="timeout">
        <AccordionTrigger>When does a session time out?</AccordionTrigger>
        <AccordionContent>
          After 30 minutes with no message and no running tool. Send a message
          to pick it up where it stopped.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="approval">
        <AccordionTrigger>Can an agent run without approval?</AccordionTrigger>
        <AccordionContent>
          Only for tools the project policy allows. Commands that change files
          or reach the network still ask.
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
