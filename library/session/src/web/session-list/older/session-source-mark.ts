/** The mark of a Session a program opened, as main's rows draw it; it goes with this folder. */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { ICONS } from "@prismshadow/penguin-ui";
import { S, programSource, type ProgramSource } from "@prismshadow/penguin-web/internal";

const SOURCE_GLYPHS: Record<ProgramSource, string> = {
  api: ICONS.plug,
  schedule: ICONS.calendar,
  cli: ICONS.terminalPrompt,
  workbench: ICONS.anvil,
};

/** The mark of a Session a program opened; null for any other. */
export function backgroundSourceMark(
  s: SessionInfo,
): { sourceGlyph: string; sourceLabel: string } | null {
  const source = programSource(s);
  if (source === null) return null;
  return { sourceGlyph: SOURCE_GLYPHS[source], sourceLabel: S.chat.sessionSource[source] };
}
