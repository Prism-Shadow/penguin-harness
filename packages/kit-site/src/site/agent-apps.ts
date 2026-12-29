import type { ComponentType } from "react"

/**
 * The finished apps an Agent learns from (plugins/agent-development, the penguin-plugin skill). They
 * are the files themselves; vite.config.ts (agentApps) turns each into a component.
 */
const modules = import.meta.glob<{ default: ComponentType }>(
  "../../../../plugins/agent-development/skills/penguin-plugin/examples/*/app.tsx",
  { query: "?part" }
)

const byName = new Map(Object.entries(modules).map(([file, load]) => [file.split("/").at(-2)!, load]))

export const loadAgentApp = async (name: string) => (await byName.get(name)?.())?.default ?? null

const sources = import.meta.glob<string>("../../../../plugins/agent-development/skills/penguin-plugin/examples/*/app.tsx", { query: "?raw", import: "default" })
const sourceByName = new Map(Object.entries(sources).map(([file, load]) => [file.split("/").at(-2)!, load]))

export const loadAgentAppSource = async (name: string) => (await sourceByName.get(name)?.()) ?? null
