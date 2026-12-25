import { GlobeIcon } from "lucide-react"

import { IconText } from "@prismshadow/penguin-kit"

export function IconTextLink() {
  return (
    <IconText
      icon={<GlobeIcon />}
      className="text-sm underline underline-offset-2"
      render={<a href="https://example.com" target="_blank" rel="noreferrer" />}
    >
      Homepage
    </IconText>
  )
}
