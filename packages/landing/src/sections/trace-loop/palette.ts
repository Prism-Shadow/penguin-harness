/** The figure's colours. One accent; the red is for what failed and for nothing else. */
import type { Solid } from "./iso";

export interface Palette {
  plate: Solid;
  /** A platform while the Agent works on it. */
  lit: Solid;
  road: Solid;
  lane: string;
  grid: string;
  shade: string;
  /** What is on the plates: an icon, a mark of a Trace nobody has read yet, and read ones. */
  ink: string;
  unread: Solid;
  read: readonly Solid[];
  fail: Solid;
  lamp: Record<"off" | "on" | "fail", Solid>;
  accent: string;
  /** The accent and the failure as numbers, for light that fades. */
  glow: string;
  alarm: string;
  /** The bird's dark coat, its face and belly, and the sides of its thickness. */
  coat: readonly [string, string];
  belly: readonly [string, string];
  edge: readonly [string, string];
  orbit: string;
  label: string;
}

const solid = (top: string, left: string, right: string, rim: string): Solid => ({
  top,
  left,
  right,
  rim,
});

export const PAPER: Palette = {
  plate: solid("#ffffff", "#dfe7f3", "#cbd7e9", "rgb(70 110 180 / 0.28)"),
  lit: solid("#f4f8ff", "#3f86f5", "#1f63dc", "#2f7bf0"),
  road: solid("#f3f7fd", "#dde6f3", "#cfdaec", "rgb(70 110 180 / 0.22)"),
  lane: "rgb(60 110 200 / 0.35)",
  grid: "60 100 170",
  shade: "rgb(30 60 120 / 0.2)",
  ink: "#26466f",
  unread: solid("#dbe3ef", "#c4cfdf", "#b6c3d6", "rgb(255 255 255 / 0.5)"),
  read: [
    solid("#2f7bf0", "#2464cc", "#1b54b3", "rgb(255 255 255 / 0.35)"),
    solid("#8db9fb", "#6d9deb", "#5c8cdb", "rgb(255 255 255 / 0.4)"),
    solid("#1c3f78", "#163260", "#112850", "rgb(255 255 255 / 0.25)"),
  ],
  fail: solid("#ee5a47", "#c9412f", "#b03424", "rgb(255 255 255 / 0.5)"),
  lamp: {
    off: solid("#e3e9f2", "#cdd7e5", "#bfcbdc", "rgb(70 110 180 / 0.3)"),
    on: solid("#3b86f6", "#2464cc", "#1b54b3", "rgb(255 255 255 / 0.6)"),
    fail: solid("#ee5a47", "#c9412f", "#b03424", "rgb(255 255 255 / 0.5)"),
  },
  accent: "#2f7bf0",
  glow: "47 123 240",
  alarm: "226 72 52",
  coat: ["#26395a", "#0b1626"],
  belly: ["#ffffff", "#d3e2fb"],
  edge: ["#0b3a9c", "#2f7bf0"],
  orbit: "#1f6cf0",
  label: "#0b0d11",
};

export const NIGHT: Palette = {
  plate: solid("#1c2330", "#111722", "#0b0f17", "rgb(165 197 250 / 0.46)"),
  lit: solid("#1a2436", "#3b7ff0", "#1e55bd", "#7db0ff"),
  road: solid("#141a25", "#0d1119", "#090c12", "rgb(150 185 245 / 0.32)"),
  lane: "rgb(140 180 250 / 0.35)",
  grid: "130 165 225",
  shade: "rgb(0 0 0 / 0.75)",
  ink: "#b9cdf0",
  unread: solid("#3a465b", "#273042", "#1e2635", "rgb(160 190 240 / 0.2)"),
  read: [
    solid("#5b9bff", "#3a6fc6", "#2d5aa6", "rgb(255 255 255 / 0.3)"),
    solid("#2f5796", "#234375", "#1c3762", "rgb(255 255 255 / 0.2)"),
    solid("#c4d9ff", "#8fa9d6", "#7891bf", "rgb(255 255 255 / 0.4)"),
  ],
  fail: solid("#ff7564", "#c84e3f", "#a63e31", "rgb(255 255 255 / 0.45)"),
  lamp: {
    off: solid("#36425a", "#232c3d", "#1b2230", "rgb(160 190 240 / 0.4)"),
    on: solid("#6ea8ff", "#3a6fc6", "#2d5aa6", "rgb(255 255 255 / 0.6)"),
    fail: solid("#ff7564", "#c84e3f", "#a63e31", "rgb(255 255 255 / 0.45)"),
  },
  accent: "#5b9bff",
  glow: "91 155 255",
  alarm: "255 117 100",
  coat: ["#35548c", "#0d1830"],
  belly: ["#ffffff", "#a9c6f8"],
  edge: ["#2a62c9", "#8dbaff"],
  orbit: "#5b9bff",
  label: "#f0f2f5",
};
