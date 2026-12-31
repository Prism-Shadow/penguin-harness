/**
 * The cases, in the order of their tabs. A further one is an entry here, its words in strings.ts
 * under the same id, and its picture in pictures/.
 */
import type { ComponentType } from "react";
import type { SiteGlyphName } from "@prismshadow/penguin-ui/site";
import type { CaseStep } from "./play";
import { ApprovalPicture } from "./pictures/approval";
import { LegacyPicture } from "./pictures/legacy";
import { PlatePicture } from "./pictures/plate";
import { RafflePicture } from "./pictures/raffle";
import { WikiPicture } from "./pictures/wiki";
import type { CasesCopy } from "./strings";

/** The ids are the keys of the copy that hold a case. */
export type CaseId = {
  [K in keyof CasesCopy]: CasesCopy[K] extends { say: string } ? K : never;
}[keyof CasesCopy];

export interface CaseEntry {
  id: CaseId;
  icon: SiteGlyphName;
  /** What the picture does, step by step, each in one of the beats named in the copy. */
  steps: readonly CaseStep[];
  /** Draws the case as it stands on a step; from the last step on, the finished picture. */
  Picture: ComponentType<{ step: number }>;
}

export const CASES: readonly CaseEntry[] = [
  {
    id: "raffle",
    icon: "trophy",
    steps: [
      { beat: 0, ms: 1300 },
      { beat: 1, ms: 2700 },
      { beat: 1, ms: 900 },
      { beat: 2, ms: 1100 },
      { beat: 2, ms: 1500 },
    ],
    Picture: RafflePicture,
  },
  {
    id: "legacy",
    icon: "angleBrackets",
    steps: [
      { beat: 0, ms: 1400 },
      { beat: 1, ms: 1500 },
      { beat: 2, ms: 1500 },
      { beat: 2, ms: 1300 },
      { beat: 2, ms: 900 },
    ],
    Picture: LegacyPicture,
  },
  {
    id: "plate",
    icon: "chip",
    steps: [
      { beat: 0, ms: 1700 },
      { beat: 1, ms: 1000 },
      { beat: 1, ms: 1400 },
      { beat: 2, ms: 1200 },
      { beat: 2, ms: 1300 },
    ],
    Picture: PlatePicture,
  },
  {
    id: "wiki",
    icon: "bookOpen",
    steps: [
      { beat: 0, ms: 1300 },
      { beat: 1, ms: 1000 },
      { beat: 1, ms: 1300 },
      { beat: 2, ms: 1100 },
      { beat: 2, ms: 1200 },
    ],
    Picture: WikiPicture,
  },
  {
    id: "approval",
    icon: "rectangleCheck",
    steps: [
      { beat: 0, ms: 900 },
      { beat: 1, ms: 1600 },
      { beat: 1, ms: 1600 },
      { beat: 2, ms: 1300 },
      { beat: 2, ms: 1300 },
      { beat: 2, ms: 1500 },
    ],
    Picture: ApprovalPicture,
  },
];
