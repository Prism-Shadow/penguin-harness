/**
 * The capabilities' icons: the product's own app artwork, so what a person sees on the map is
 * what they will look for in the app. Four abilities are not apps and have no artwork there;
 * they are drawn here in the same system (`app-art.ts` in packages/ui holds its rules).
 */
import { ICONS } from "../../../../ui/src/components/icons/icons";
import {
  deep,
  gloss,
  lit,
  pale,
  porcelain,
  t,
  W,
} from "../../../../ui/src/components/icons/app-tile-icon/art-paints";
import {
  circle,
  poly,
  polyline,
  rect,
  ring,
} from "../../../../ui/src/components/icons/app-tile-icon/art-shapes";
import { appArtOf, pluginArtOf } from "@prismshadow/penguin-ui/site";
import type { AppArt } from "@prismshadow/penguin-ui/site";

/** Chat: hand over work and watch it happen: a white speech bubble, three dots being typed. */
const CHAT_ART: AppArt = {
  tile: "green",
  hue: "green",
  glyph: ICONS.bubbleLines,
  layers: [
    { d: rect(4, 6.5, 40, 29, 11), fill: porcelain("green") },
    { d: poly(11, 32, 23, 34, 10.5, 43), fill: t("green", 100) },
    { d: circle(15, 21, 3) + circle(24, 21, 3) + circle(33, 21, 3), fill: deep("green") },
  ],
};

/** Session: a conversation that can go on, or fork: one white line that parts in two. */
const SESSION_ART: AppArt = {
  tile: "teal",
  hue: "teal",
  glyph: ICONS.history,
  layers: [
    { d: "M15 38V10M15 28C15 21 33 25 33 14", fill: t("teal", 100), stroke: 4 },
    { d: circle(15, 38, 5.6) + circle(15, 10, 5.6), fill: porcelain("teal") },
    { d: circle(33, 12, 5.6), fill: lit("yellow") },
  ],
};

/** Project: what a group of Agents shares: an orange briefcase, its white clasp. */
const PROJECT_ART: AppArt = {
  tile: "white",
  hue: "orange",
  glyph: ICONS.users,
  layers: [
    { d: ring(24, 13.5, 8, 3.4), fill: deep("orange") },
    { d: rect(4.5, 13, 39, 28, 5.5), fill: lit("orange") },
    { d: "M4.5 24Q24 33 43.5 24V19Q24 27 4.5 19Z", fill: t("orange", 700), opacity: 0.5 },
    { d: rect(20, 23.5, 8, 7.5, 2.4), fill: [W, t("orange", 100)] },
    gloss(rect(8.5, 15, 31, 2.8, 1.4), 0.36),
  ],
};

/** File Browser: read and edit beside the chat: a white page of lines, a folded corner. */
const FILES_ART: AppArt = {
  tile: "orange",
  hue: "orange",
  glyph: ICONS.file,
  layers: [
    {
      d: "M9 9A4 4 0 0 1 13 5H28L39 16V39A4 4 0 0 1 35 43H13A4 4 0 0 1 9 39Z",
      fill: porcelain("orange"),
    },
    { d: poly(28, 5, 39, 16, 28, 16), fill: pale("orange") },
    {
      d: polyline(16, 23, 32, 23) + polyline(16, 29.5, 32, 29.5),
      fill: t("orange", 300),
      stroke: 3,
    },
    { d: polyline(16, 36, 25, 36), fill: t("orange", 500), stroke: 3 },
  ],
};

const DRAWN: Record<string, AppArt> = {
  "capabilities/chat": CHAT_ART,
  "capabilities/session": SESSION_ART,
  "capabilities/project": PROJECT_ART,
  "capabilities/file-browser": FILES_ART,
};

/** The app each capability is in the product. */
const APPS: Record<string, string> = {
  "capabilities/agent": "agents",
  "capabilities/workspace": "workspace",
  "capabilities/model": "models",
  "capabilities/plugins": "plugins",
  "capabilities/app-center": "app-center",
  "capabilities/machines": "machines",
  "capabilities/cost": "usage",
  "capabilities/resources": "tasks",
  "capabilities/terminal": "terminal",
  "capabilities/browser": "builtin-browser",
  "capabilities/trigger": "schedules",
  "capabilities/world": "messaging",
};

/** A capability's artwork, and that of a plugin of ours; anything else has a line icon or none. */
export function artOf(id: string, source?: string): AppArt | undefined {
  if (id === "capabilities/a2ui") return pluginArtOf("@penguinharness/a2ui");
  if (id in APPS) return appArtOf(APPS[id]!);
  if (id in DRAWN) return DRAWN[id];
  return source?.startsWith("plugin:")
    ? pluginArtOf(`@penguinharness/${source.slice("plugin:".length)}`)
    : undefined;
}
