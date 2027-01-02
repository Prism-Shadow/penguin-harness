/** The figure's colours. One accent; the red is for what failed and for nothing else. */
import type { Solid } from "./iso";

/** How one version of the Agent looks: its dark coat, its face and belly, its sides, its trail. */
export interface Form {
  coat: readonly [string, string];
  belly: readonly [string, string];
  edge: readonly [string, string];
  orbit: string;
}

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
  /** The gate's posts and its arm at rest, and the dashed way back. */
  post: Solid;
  arm: string;
  back: string;
  /** The Agent as it is in its first, second and every later version. */
  forms: readonly [Form, Form, Form];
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
  post: solid("#eef3fb", "#a9bad3", "#8ea3c2", "rgb(50 90 160 / 0.45)"),
  arm: "#7f97ba",
  back: "rgb(50 100 190 / 0.6)",
  forms: [
    {
      coat: ["#6b7a91", "#3c4a60"],
      belly: ["#ffffff", "#e3e8f0"],
      edge: ["#8d9db5", "#b9c5d6"],
      orbit: "#9fb4d4",
    },
    {
      coat: ["#26395a", "#0b1626"],
      belly: ["#ffffff", "#d3e2fb"],
      edge: ["#0b3a9c", "#2f7bf0"],
      orbit: "#1f6cf0",
    },
    {
      coat: ["#3f8cff", "#0a37b0"],
      belly: ["#ffffff", "#cfe3ff"],
      edge: ["#1453d6", "#6fb6ff"],
      orbit: "#2f7bf0",
    },
  ],
};

export const NIGHT: Palette = {
  plate: solid("#263044", "#182132", "#111826", "rgb(175 205 255 / 0.62)"),
  lit: solid("#1d2a42", "#3b7ff0", "#1e55bd", "#7db0ff"),
  road: solid("#1a2231", "#111824", "#0c111a", "rgb(160 195 250 / 0.42)"),
  lane: "rgb(140 180 250 / 0.35)",
  grid: "130 165 225",
  shade: "rgb(0 0 0 / 0.75)",
  ink: "#b9cdf0",
  unread: solid("#52627e", "#364259", "#2a3449", "rgb(170 200 245 / 0.25)"),
  read: [
    solid("#5b9bff", "#3a6fc6", "#2d5aa6", "rgb(255 255 255 / 0.3)"),
    solid("#2f5796", "#234375", "#1c3762", "rgb(255 255 255 / 0.2)"),
    solid("#c4d9ff", "#8fa9d6", "#7891bf", "rgb(255 255 255 / 0.4)"),
  ],
  fail: solid("#ff7564", "#c84e3f", "#a63e31", "rgb(255 255 255 / 0.45)"),
  lamp: {
    off: solid("#4c5d7c", "#313d54", "#263044", "rgb(170 200 245 / 0.5)"),
    on: solid("#6ea8ff", "#3a6fc6", "#2d5aa6", "rgb(255 255 255 / 0.6)"),
    fail: solid("#ff7564", "#c84e3f", "#a63e31", "rgb(255 255 255 / 0.45)"),
  },
  accent: "#5b9bff",
  glow: "91 155 255",
  alarm: "255 117 100",
  post: solid("#8ea6cf", "#56698c", "#3f4f6c", "rgb(200 220 255 / 0.7)"),
  arm: "#a9bfe4",
  back: "rgb(165 197 255 / 0.8)",
  forms: [
    {
      coat: ["#5d6b82", "#333e50"],
      belly: ["#e9eef6", "#b3bfd0"],
      edge: ["#4a5870", "#8494ac"],
      orbit: "#73849e",
    },
    {
      coat: ["#35548c", "#0d1830"],
      belly: ["#ffffff", "#a9c6f8"],
      edge: ["#2a62c9", "#8dbaff"],
      orbit: "#5b9bff",
    },
    {
      coat: ["#5aa2ff", "#1546c4"],
      belly: ["#ffffff", "#c9dfff"],
      edge: ["#3b83ff", "#b9deff"],
      orbit: "#8fc2ff",
    },
  ],
};
