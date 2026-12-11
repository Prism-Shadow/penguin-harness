import { Link } from "@prismshadow/penguin-kit"

export default function LinkStandalone() {
  return (
    <div className="flex w-full max-w-sm items-center justify-between rounded-lg border p-3 text-sm">
      <span>API key</span>
      <div className="flex gap-4">
        <Link variant="standalone" href="#keys">
          Manage keys
        </Link>
        <Link variant="standalone" href="https://console.anthropic.com" external>
          Get a key
        </Link>
      </div>
    </div>
  )
}
