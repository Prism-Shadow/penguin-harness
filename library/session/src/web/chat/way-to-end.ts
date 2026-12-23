/**
 * How far the transcript around a card still goes down in this frame: the way to its end while it
 * follows that (`stream-follow.ts` has the rule), else 0. The transcript goes there once it has seen
 * what grew, after the frame's callbacks and before the frame is painted.
 */
import { createContext } from "react";

export const WayToEndContext = createContext<() => number>(() => 0);
