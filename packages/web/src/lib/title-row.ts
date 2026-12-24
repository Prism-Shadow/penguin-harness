import { createContext, useContext } from "react";

export const TitleRowContext = createContext(false);

/** Whether the page this renders in has its title on the window's top row (not in a dock, on a phone). */
export const useTitleRow = (): boolean => useContext(TitleRowContext);
