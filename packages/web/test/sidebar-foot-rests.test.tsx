// @vitest-environment jsdom
/**
 * The column renders with every change of the conversations. Its foot shows none of them, and rests:
 * what the frame hands it stays the same between two renders.
 */
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import type { MainSidebarState } from "@prismshadow/penguin-library-session/web";
import type { BadgeEntry } from "../src/lib/sidebar-modes";
import { mount, unmountAll } from "./helpers/dom";

const drawn = vi.hoisted(() => ({ marks: 0 }));
vi.mock("../src/state/auth", () => ({
  useAuth: () => ({ user: { userId: "harbour", displayName: "Harbour Master", isAdmin: true } }),
}));
vi.mock("../src/state/sessions", () => ({
  useArchivedWaiting: () => 0,
  useSessions: () => ({ sessions: [], loading: false }),
}));

const { SidebarAccountFooter } = await import("../src/web-app/sidebar/account-footer");
const { createMainSidebarNavigation } = await import("../src/web-app/sidebar/main-navigation");

function Mark() {
  drawn.marks++;
  return <span data-mark="" />;
}
const slotBadges = [
  { id: "balance", anchor: "account", order: 10, badge: { Mark } },
] as unknown as readonly BadgeEntry[];

/** The column as the conversations change: all it reads is new, and says the same. */
function Column({ note }: { note?: string }) {
  const { footer } = createMainSidebarNavigation({
    slotBadges,
    location: { pathname: "/chat" },
    modeStates: [],
    currentMode: -1,
    navPages: [],
    notes: new Map(note === undefined ? [] : [["account", { text: note }]]),
  } as unknown as MainSidebarState);
  return (
    <MemoryRouter>
      <SidebarProvider>
        <SidebarAccountFooter {...footer} />
      </SidebarProvider>
    </MemoryRouter>
  );
}

afterEach(unmountAll);

it("the foot rests while the column around it renders, and says a new note", async () => {
  const { container, rerender } = await mount(<Column />);
  expect(container.querySelectorAll("[data-mark]")).toHaveLength(1);
  const before = drawn.marks;
  await rerender(<Column />);
  expect(drawn.marks).toBe(before);
  await rerender(<Column note="Low balance" />);
  expect(container.innerHTML).toContain("Low balance");
});
