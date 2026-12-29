/**
 * What the kit and penguin-ui share while the app has screens on both.
 *
 * - One registry of unsaved forms and running saves (older-plugins/unsaved.ts): a leave on either side finds the
 *   forms of both.
 * - One stack of open layers for Escape (escape.ts).
 * - The kit's strings, tooltips and toasts stand at the app's root beside penguin-ui's.
 */
import type { ReactNode } from "react";
import { KitProvider, Toaster, TooltipProvider } from "@prismshadow/penguin-kit";
import "../older-plugins/unsaved";
import { useLocale } from "../state/locale";
import { joinEscapeLayers } from "./escape";

if (typeof document !== "undefined") joinEscapeLayers();

export function KitBeside({ children }: { children: ReactNode }) {
  const { locale } = useLocale();
  return (
    <KitProvider locale={locale}>
      <TooltipProvider>
        {children}
        <Toaster position="top-center" />
      </TooltipProvider>
    </KitProvider>
  );
}
