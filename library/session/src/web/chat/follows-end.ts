/**
 * Whether the transcript around a card goes along with its end right now (`stream-follow.ts` has
 * the rule). A card asks as it opens: the view then travels down through what opens.
 */
import { createContext } from "react";

export const FollowsEndContext = createContext<() => boolean>(() => false);
