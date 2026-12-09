import { Link } from "@prismshadow/penguin-kit"

export default function LinkDemo() {
  return (
    <p className="max-w-sm text-sm leading-relaxed">
      Agents follow the rules in your project&apos;s <Link href="#agents">AGENTS.md</Link>. Read{" "}
      <Link href="https://docs.anthropic.com" external>
        the model docs
      </Link>{" "}
      for the limits of each model.
    </p>
  )
}
