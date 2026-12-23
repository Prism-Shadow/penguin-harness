/**
 * The drawing a plugin wears everywhere in Settings — in the lists of plugins and of module
 * requests, and at the top of its own page, where it plays its motion once — by its name in the
 * page icons (settings-kit.tsx). A plugin's own picture is not drawn here: it may be a one-colour
 * line mark, and it has no motion. A plugin this table does not list wears the drawing its web
 * half names for its Settings page, else the puzzle.
 */

/** The plugins that ship with the app, by the last part of their package's name. */
const DRAWINGS: Readonly<Record<string, string>> = {
  "agent-company": "company",
  "agent-development": "bot",
  "agent-state-gitcl": "terminal",
  "agent-state-gix": "gitBranch",
  backup: "backup",
  "browser-automation": "appWindow",
  "computer-use": "pointer",
  "data-analysis": "chart",
  goal: "target",
  "model-development": "multimodal",
  "multimodal-tools": "image",
  "penguin-support": "lifebuoy",
  "penguin-testing-electron": "flask",
  plan: "checklist",
  "software-development": "developer",
  storage: "hardDrive",
  "task-manager": "activity",
  "trace-lookup": "route",
  "use-bento-slides": "slides",
};

/** The scope the shipped plugins are published under: another author's `backup` is not ours. */
const OWN_SCOPE = "@penguinharness/";

export function pluginDrawing(pkg: string, own?: string): string {
  if (pkg.startsWith(OWN_SCOPE)) {
    const name = pkg.slice(OWN_SCOPE.length);
    if (name.startsWith("sandbox-")) return "sandbox";
    if (Object.hasOwn(DRAWINGS, name)) return DRAWINGS[name]!;
  }
  return own ?? "puzzle";
}
