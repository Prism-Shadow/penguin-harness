/**
 * Settings as the app mounts it, for the suites that open its pages: the providers a page reads,
 * the runtime that remembers the visit, and the route. The server is the suite's own fetch fake.
 */
import {
  createElement as h,
  type FunctionComponent,
  type ReactElement,
  type ReactNode,
} from "react";
import { vi } from "vitest";
import { SidebarProvider, TooltipProvider } from "@prismshadow/penguin-kit";
import { SettingsRoutePage } from "@prismshadow/penguin-library-setting/web/settings-route";
import { SettingsRuntime } from "@prismshadow/penguin-library-setting/web/settings-runtime";
import { CompanyContext, type CompanyContextValue } from "../../src/lib/company-context";
import { AuthProvider } from "../../src/state/auth";
import { BackgroundProvider } from "../../src/state/background";
import { LocaleProvider, LocaleScope } from "../../src/state/locale";
import { ProjectProvider } from "../../src/state/project";
import { SessionsProvider } from "../../src/state/sessions";
import { ThemeProvider } from "../../src/state/theme";

/** Company mode as Settings reads it: the server's switch and the user's, both on. */
const COMPANY = {
  serverEnabled: true,
  personalEnabled: true,
  setPersonalEnabled: () => {},
} as unknown as CompanyContextValue;

/** jsdom has no `matchMedia`; the theme asks it for the system's mode. For a `beforeEach`. */
export const stubMatchMedia = () =>
  void vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

/** The conversations, with no feature listening to the user's events. */
const Sessions = ({ children }: { children: ReactNode }) =>
  h(SessionsProvider, { userEvents: [], children });

/** Settings inside a router; `beside` mounts next to it (the app's leave guard and its card). */
export function settingsTree(...beside: ReactNode[]): ReactElement {
  const inside = h(
    CompanyContext.Provider,
    { value: COMPANY },
    h(SidebarProvider, null, h(SettingsRuntime), h(SettingsRoutePage), ...beside),
  );
  // As the app nests them (main.tsx, App.tsx), outermost first.
  const nesting: FunctionComponent<{ children: ReactNode }>[] = [
    LocaleProvider,
    ThemeProvider,
    BackgroundProvider,
    AuthProvider,
    LocaleScope,
    ProjectProvider,
    TooltipProvider,
    Sessions,
  ];
  return nesting.reduceRight<ReactElement>((tree, Provider) => h(Provider, null, tree), inside);
}
