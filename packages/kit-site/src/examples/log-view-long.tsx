import { LogView, LogViewContent, LogViewHeader, LogViewTitle } from "@prismshadow/penguin-kit"

import { serverLogLines, todayISO } from "../blocks/demo-data"

const levels = ["INFO", "INFO", "INFO", "DEBUG", "WARN"]
const lines = Array.from(
  { length: serverLogLines },
  (_, i) =>
    `${todayISO}T10:${String(Math.floor(i / 60) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z ${levels[i % levels.length]} request ${i + 1} handled in ${(i * 7) % 230}ms`
)

export function LogViewLong() {
  return (
    <LogView className="w-full max-w-2xl">
      <LogViewHeader>
        <LogViewTitle>{`server.log (${serverLogLines.toLocaleString("en-US")} lines)`}</LogViewTitle>
      </LogViewHeader>
      <LogViewContent lines={lines} lineNumbers className="h-72" />
    </LogView>
  )
}
