import { Heading } from "@prismshadow/penguin-kit"

import { versions } from "../blocks/demo-data"

export function TypographyH1() {
  return (
    <Heading level={1} className="text-center text-balance">
      {`PenguinHarness ${versions.nextRelease}: approvals you can read`}
    </Heading>
  )
}
