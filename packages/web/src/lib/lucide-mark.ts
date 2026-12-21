/**
 * A Lucide icon drawn from its id, loaded on demand: the component and the id table load only when
 * a manifest's icon is first drawn (lib/lucide-by-name.tsx), so a page that never draws one ships
 * neither.
 */
import { lazy } from "react";

export const LucideByName = lazy(() => import("./lucide-by-name"));
