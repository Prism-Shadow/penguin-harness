import designMd from "../../../kit/DESIGN.md?raw"

import { rawSections } from "../../scripts/lib/design-sections.mjs"

/**
 * A Design page's DESIGN.md sections, exactly as agents read them (the skill ships DESIGN.md as
 * references/design.md). Always the English file: agents use it whatever the site language.
 */
export function agentTextOf(sections: string[]): string {
  return `${rawSections(designMd, sections)}\n`
}
