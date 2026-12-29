/** Prompts put into the box from outside: an example, a shortcut, a schedule, a reply's choice. */
import { useRef, useState, type ReactNode, type RefObject } from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

import { buildExampleFill } from "../example-fill";
import type { ComposerControl } from "./props";

/**
 * Words the person typed are replaced only after they confirm; what an earlier fill put there, and
 * nobody touched, goes at once.
 */
export function useFill(
  textRef: RefObject<string>,
  skills: readonly SkillMetadataItem[],
  put: (text: string, skills: string[]) => void,
): { fillPrompt: ComposerControl["fillPrompt"]; dialog: ReactNode } {
  const last = useRef<string | null>(null);
  const [asked, setAsked] = useState<Parameters<typeof fill> | null>(null);
  const fill: ComposerControl["fillPrompt"] = (prompt, exampleSkills) => {
    const installedSkills = skills.map((s) => s.name);
    const filled = buildExampleFill({ prompt, exampleSkills, installedSkills });
    last.current = filled.text;
    put(filled.text, filled.skills);
  };
  const clears = asked?.[0] === "";
  return {
    fillPrompt: (prompt, pinnedSkills) => {
      const typed = textRef.current;
      const isTyped = typed.trim() !== "" && typed !== prompt && typed !== last.current;
      if (isTyped) setAsked([prompt, pinnedSkills]);
      else fill(prompt, pinnedSkills);
    },
    dialog: (
      <AlertDialog open={asked !== null} onOpenChange={(open) => !open && setAsked(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {clears ? S.chat.clearTypedTitle : S.chat.replaceTypedTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {clears ? S.chat.clearTypedBody : S.chat.replaceTypedBody}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (asked !== null) fill(...asked);
                setAsked(null);
              }}
            >
              {clears ? S.chat.clearTyped : S.chat.replaceTyped}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
  };
}
