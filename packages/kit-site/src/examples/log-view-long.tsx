import { LogView, LogViewContent, LogViewHeader, LogViewTitle } from "@prismshadow/penguin-kit"

const levels = ["INFO", "INFO", "INFO", "DEBUG", "WARN"]
const lines = Array.from(
  { length: 100_000 },
  (_, i) =>
    `2026-12-09T10:${String(Math.floor(i / 60) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}Z ${levels[i % levels.length]} request ${i + 1} handled in ${(i * 7) % 230}ms`
)

export function LogViewLong() {
  return (
    <LogView className="w-full max-w-2xl">
      <LogViewHeader>
        <LogViewTitle>server.log (100,000 lines)</LogViewTitle>
      </LogViewHeader>
      <LogViewContent lines={lines} lineNumbers className="h-72" />
    </LogView>
  )
}
