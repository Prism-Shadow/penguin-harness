# Modalities

What a model reads or makes, as small coloured tiles: text, images, video, audio, files, embeddings.

Import from `@prismshadow/penguin-kit`: `Modalities`, `useModalityNames`.

## Props

- **Modalities** `kinds: readonly ("audio" | "video" | "image" | "text" | "file" | "embedding")[]`, `named?: boolean`

## Usage

```tsx
import { Modalities } from "@prismshadow/penguin-kit"
```

```tsx
<Modalities kinds={["image", "audio"]} />
```

One tooltip over the tiles names them all, and a screen reader reads the same names. Leave out what goes without saying: in a list of chat models, every one reads text.

In a table row that opens something, give it `className="relative"`, so it lies above the row’s button.

## A whole example

```tsx
import { ArrowRightIcon } from "lucide-react"

import {
  Modalities,
  Stat,
  StatDescription,
  StatLabel,
  StatValue,
  useModalityNames,
  type Modality,
} from "@prismshadow/penguin-kit"

const reads: Modality[] = ["text", "image", "audio"]
const makes: Modality[] = ["text"]

export function ModalitiesNamed() {
  const from = useModalityNames(reads)
  const to = useModalityNames(makes)
  return (
    <Stat variant="outline" size="sm" className="w-64">
      <StatLabel>Input and output</StatLabel>
      <StatValue>
        <Modalities named kinds={reads} />
        <ArrowRightIcon aria-hidden className="text-muted-foreground mx-1 size-4" />
        <Modalities named kinds={makes} />
      </StatValue>
      <StatDescription>
        {from} → {to}
      </StatDescription>
    </Stat>
  )
}
```
