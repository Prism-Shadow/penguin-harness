/** The reply's state as its blocks read it, and the one way they change it. */
import { createContext, useContext } from "react";
import type { FloeScope } from "@prismshadow/floe";
import type { FloeChanges } from "./reader-state";

export interface FloeScopeValue {
  scope: FloeScope;
  change: (patch: FloeChanges) => void;
}

const EMPTY: FloeScopeValue = { scope: { get: () => undefined }, change: () => {} };

export const FloeScopeContext = createContext<FloeScopeValue>(EMPTY);

export function useFloeScope(): FloeScopeValue {
  return useContext(FloeScopeContext);
}
