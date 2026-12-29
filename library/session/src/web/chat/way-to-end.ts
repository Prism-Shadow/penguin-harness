/**
 * How far the view still goes down in this frame to the end it follows, else 0: it goes there after
 * the frame's callbacks, once it has seen what grew.
 */
import { createContext } from "react";

export const WayToEndContext = createContext<() => number>(() => 0);
