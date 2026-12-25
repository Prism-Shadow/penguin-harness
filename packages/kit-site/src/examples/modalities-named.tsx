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
