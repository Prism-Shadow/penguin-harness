import { LogView, LogViewContent } from "@prismshadow/penguin-kit"

import { retryPolicy } from "../blocks/demo-data"

const lines = [
  "Error: connect ECONNREFUSED 127.0.0.1:5432",
  "    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16) while connecting to postgres://penguin@127.0.0.1:5432/penguin_harness_development?sslmode=disable&application_name=penguin-server",
  `Retrying in ${retryPolicy.seconds}s (attempt 2 of ${retryPolicy.attempts})`,
]

export function LogViewWrap() {
  return (
    <LogView className="w-full max-w-md">
      <LogViewContent lines={lines} wrap lineNumbers />
    </LogView>
  )
}
