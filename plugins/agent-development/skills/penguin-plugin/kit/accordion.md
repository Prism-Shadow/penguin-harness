# Accordion

Headings that each open a section below them, for FAQs and settings that most people skip.

Import from `@prismshadow/penguin-kit`: `Accordion`, `AccordionItem`, `AccordionTrigger`, `AccordionContent`.

## Props

- **Accordion** `value?: AccordionValue<any>`, `defaultValue?: AccordionValue<any>`, `disabled?: boolean`, `hiddenUntilFound?: boolean`, `keepMounted?: boolean`, `loopFocus?: boolean`, `onValueChange?: (value: AccordionValue<any>) => void`, `multiple?: boolean`, `orientation?: "horizontal" | "vertical"`
- **AccordionItem** `value?: any`, `onOpenChange?: (open: boolean) => void`, `disabled?: boolean`
- **AccordionContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`

## Usage

```tsx
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Accordion defaultValue={["item-1"]}>
  <AccordionItem value="item-1">
    <AccordionTrigger>What counts toward the budget?</AccordionTrigger>
    <AccordionContent>
      Input and output tokens on every model, at each model’s own price.
    </AccordionContent>
  </AccordionItem>
</Accordion>
```

## Composition

Use the following composition to build an `Accordion`:

```text
Accordion
├── AccordionItem
│   ├── AccordionTrigger
│   └── AccordionContent
└── AccordionItem
    ├── AccordionTrigger
    └── AccordionContent
```

## A whole example

```tsx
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
          Input and output tokens on every model, at each model’s own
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
```
