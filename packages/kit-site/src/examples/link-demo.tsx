import { Link } from "@prismshadow/penguin-kit"

export default function LinkDemo() {
  return (
    <p className="max-w-sm text-sm leading-relaxed">
      Agents follow the rules in your project&apos;s{" "}
      <Link href="#agents">
        <code className="font-mono">AGENTS.md</code>
      </Link>
      {". Read the "}
      <Link href="https://docs.anthropic.com" external>
        model docs
      </Link>
      {" for the limits of each model."}
    </p>
  )
}
