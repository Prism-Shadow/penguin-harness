/**
 * The search palette inside the signed-in shell: every source this Project has data for, and the
 * ones other modules add (the App Center's apps, the Settings rows). While it is mounted the root
 * host stands down (lib/palette/palette-store.ts).
 *
 * Local first: each source answers at once from what the server already handed the page; a server
 * search joins after a pause in typing. Nothing is read before the panel opens.
 */
import { useEffect, useMemo, useState } from "react";
import { useMatch } from "react-router";
import { PaletteDialog } from "../../components/palette/palette-dialog";
import { useAddedPaletteSources, useHostShellPalette } from "../../lib/palette/palette-store";
import type { PalettePlace, PaletteSource } from "../../lib/palette/palette-types";
import { S } from "../../lib/strings";
import { listSource } from "../../rescue/palette";
import { useAuth } from "../../state/auth";
import { useAgents } from "./agents";
import { usePages, useShellCommands } from "./commands";
import { useConversations, useUnderWay } from "./conversations";
import { useFiles, useWorkspaces } from "./folders";
import { forgetOtherProjects } from "./other-projects";
import { usePlacePicker, useStandingPlace } from "./place-picker";
import { useShellActions } from "./shell-actions";

/** Mounted once in the app layout. */
export function ShellPalette() {
  useHostShellPalette();
  const { user } = useAuth();
  const added = useAddedPaletteSources();
  const [chosen, setPlace] = useState<PalettePlace>({ projectId: null, machine: "all" });
  const place = useStandingPlace(chosen);
  const sources = useMemo<PaletteSource[]>(
    () => [
      {
        id: "under-way",
        tab: "conversations",
        order: 5,
        recentOnly: true,
        heading: () => S.commandPalette.headings.underWay,
        // This Project's are there from the start: a later one is another's.
        laterHeading: () => S.commandPalette.headings.underWayElsewhere,
        use: (q) => useUnderWay(q, useShellActions()),
      },
      {
        id: "conversations",
        tab: "conversations",
        order: 10,
        starts: true,
        heading: () => S.commandPalette.headings.conversations,
        use: (q) =>
          useConversations(
            q,
            useShellActions(),
            useMatch("/chat/:sessionId")?.params.sessionId ?? null,
          ),
      },
      {
        id: "agents",
        defer: true,
        tab: "agents",
        order: 20,
        heading: () => S.commandPalette.headings.agents,
        use: (q) => useAgents(q, useShellActions()),
      },
      {
        id: "workspaces",
        tab: "workspaces",
        order: 30,
        heading: () => S.commandPalette.headings.workspaces,
        use: (q) => useWorkspaces(q, useShellActions()),
      },
      {
        id: "files",
        defer: true,
        tab: "workspaces",
        order: 35,
        heading: () => S.commandPalette.headings.files,
        use: (q) => useFiles(q, useShellActions()),
      },
      listSource(
        "commands",
        "commands",
        60,
        () => S.commandPalette.headings.commands,
        () => useShellCommands(useShellActions()),
      ),
      // The pages are a handful of rows from memory: they paint with the commands, so the
      // Commands tab is whole in its first frame.
      listSource(
        "pages",
        "commands",
        65,
        () => S.commandPalette.headings.navigation,
        () => usePages(useShellActions()),
      ),
      ...added,
    ],
    [added],
  );
  const picker = usePlacePicker(place, setPlace);
  const userId = user?.userId;
  useEffect(() => forgetOtherProjects, [userId]);
  return (
    <PaletteDialog
      sources={sources}
      place={place}
      placePicker={picker}
      userId={user?.userId ?? null}
    />
  );
}
