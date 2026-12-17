import { Link as RouterLink } from "react-router"

import { Link } from "@prismshadow/penguin-kit"

export default function LinkRouter() {
  return (
    <Link variant="standalone" render={<RouterLink to="/docs/components/button" />}>
      Button docs
    </Link>
  )
}
