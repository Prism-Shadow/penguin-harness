/**
 * A Session's stored draft, and the two that write it: its message box (use-session-draft.ts), and
 * before that is there the stand-in which has the keyboard (type-ahead.ts). Each saves through a
 * `BoxDraft`, so neither writes over what another window or device stored meanwhile.
 *
 * ONE DRAFT, ONE STARTING POINT. A `BoxDraft` compares what is stored with what its box last saved,
 * and takes the difference for somebody else's words. So a box that takes over text it was not
 * typed in goes on with the `BoxDraft` that text was saved through ({@link HeldDraft}). With its own
 * one it would find the last letters of the stand-in and join them once more.
 */
import { BoxDraft, isDraftKnown, randomHex } from "@prismshadow/penguin-web/internal";
import { clearDraft, saveDraft, storedDraft, type DraftCache } from "./draft-cache";

/** A Session's draft with what it keeps of `draft`: nothing empty but the text. */
export function kept(draft: DraftCache): DraftCache {
  const { id, text, handoffAgentId, switchModelRef, skills, steeringSkills } = draft;
  const { sending, tookBack, sentOn } = draft;
  return {
    ...(id ? { id } : {}),
    text: text ?? "",
    ...(handoffAgentId ? { handoffAgentId } : {}),
    ...(switchModelRef ? { switchModelRef } : {}),
    ...(skills?.length ? { skills } : {}),
    ...(steeringSkills?.length ? { steeringSkills } : {}),
    ...(sending ? { sending } : {}),
    ...(tookBack?.length ? { tookBack } : {}),
    ...(sentOn?.length ? { sentOn } : {}),
  };
}

/** Stores a Session's draft; an empty one leaves no entry behind. */
export function putDraft(key: string, draft: DraftCache): void {
  const all = kept(draft);
  const isEmpty = Object.keys(all).every((name) => name === "id" || name === "text") && !all.text;
  if (isEmpty) clearDraft(key);
  else saveDraft(key, all);
}

export const boxDraftOf = (key: string, was: DraftCache) =>
  new BoxDraft<DraftCache>(
    {
      read: () => storedDraft(key),
      write: (draft) => putDraft(key, draft),
      isKnown: () => isDraftKnown(key),
    },
    kept(was),
  );

/** The draft of a Session whose box is not there yet, for as long as a stand-in is typed in. */
export class HeldDraft {
  /** What the stand-in saved last. */
  text = "";
  id = randomHex(16);
  readonly box: BoxDraft<DraftCache> | null;

  constructor(
    /** Null where nobody's drafts are stored. */
    readonly key: string | null,
    private readonly skills: string[] = [],
  ) {
    this.box = key === null ? null : boxDraftOf(key, {});
  }

  save(text: string): void {
    this.text = text;
    // The stand-in shows no words from elsewhere. The box that takes the draft over does.
    const both = this.box?.save(kept({ id: this.id, text, skills: this.skills }), () => false);
    if (both?.id !== undefined) this.id = both.id;
  }
}
