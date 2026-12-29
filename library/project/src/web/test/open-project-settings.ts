/** Mounts a screen of this module in the providers the app has around it. */
import { createElement as h, useState, type ReactElement } from "react";
import { MemoryRouter } from "react-router";
import {
  AuthProvider,
  MachinesProvider,
  ProjectProvider,
  SessionsProvider,
  UnsavedPrompt,
} from "@prismshadow/penguin-web/internal";
import { mount } from "@prismshadow/penguin-web/test-helpers/dom";
import "@prismshadow/penguin-web/test-helpers/kit-beside";
import {
  ProjectSettingsDialog,
  type SettingsTab,
} from "../projects/project-dialogs/project-settings-dialog";

export function mountInApp(screen: ReactElement) {
  const sessions = h(SessionsProvider, null, screen, h(UnsavedPrompt));
  const project = h(ProjectProvider, null, h(MachinesProvider, null, sessions));
  return mount(h(MemoryRouter, null, h(AuthProvider, null, project)));
}

export function ProjectSettings({ first, onClose }: { first: SettingsTab; onClose: () => void }) {
  const [tab, setTab] = useState(first);
  return h(ProjectSettingsDialog, { tab, onSelectTab: setTab, onClose });
}

/** The Project settings on one page; the rail switches it, as the address does in the app. */
export const openProjectSettings = (first: SettingsTab, onClose: () => void = () => {}) =>
  mountInApp(h(ProjectSettings, { first, onClose }));
