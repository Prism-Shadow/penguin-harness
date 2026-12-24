/**
 * An employee's avatar on a company surface: the picture the organization gave it, else the
 * Agent's own picture, else the Agent's default avatar (the mascot, in the Agent's colour).
 *
 * The organization's picture (its `avatars/` directory) comes first, like the employee's name:
 * the same Agent may be pictured differently here than anywhere else, and only here. It is looked
 * up in the open organization's chart rather than passed down by every caller — a channel
 * message, a desk row and a ticket all name an employee by id only — and the Agent's own in the
 * Agent list, through the one lookup every surface uses (lib/agent-avatar.ts).
 */
import type { ReactNode } from "react";

import { AgentAvatar, Avatar, AvatarFallback, cn } from "@prismshadow/penguin-kit";
import { CogIcon } from "lucide-react";
import { api, useAgentAvatarSrc } from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";

/**
 * How large a face is drawn, by where it sits. These are a chat product's rungs rather than
 * the icon scale's: a face is how a reader finds a PERSON in a list or a conversation, and at
 * a line glyph's 14px a picture is a smudge. A list row carries one that still fits a one-line
 * row; a message run is led by one large enough to recognise at a glance, as every messenger
 * does it.
 */
export const FACE_PX = {
  /** A row of a list: the sidebar's desks, a channel's members. */
  row: 22,
  /** The size-9 tile that leads a run of channel messages. */
  message: 36,
} as const;

/** The picture an employee is drawn with on a company surface; undefined draws the default. */
export function useEmployeeAvatarSrc(): (agentId: string) => string | undefined {
  const { currentOrg, orgChart } = useCompany();
  const agentPicture = useAgentAvatarSrc();
  return (agentId) => {
    const rev = orgChart?.employees.find((e) => e.agentId === agentId)?.avatarRev;
    if (currentOrg !== null && rev !== undefined) {
      return api.orgEmployeeAvatarUrl(currentOrg.projectId, currentOrg.orgId, agentId, rev);
    }
    return agentPicture(agentId);
  };
}

export function EmployeeAvatar({
  id,
  size = 18,
  className,
  children,
}: {
  id: string;
  size?: number;
  className?: string;
  /** What sits on it: the kit's AvatarBadge. */
  children?: ReactNode;
}) {
  const pictureOf = useEmployeeAvatarSrc();
  return (
    <AgentAvatar
      id={id}
      size={size}
      src={pictureOf(id)}
      {...(className !== undefined ? { className } : {})}
    >
      {children}
    </AgentAvatar>
  );
}

/**
 * Whoever is not an employee, at any size: a person is the kit's default person glyph, "everyone"
 * the people glyph, the system a cog. One drawing on every company surface (a member row, a
 * mention, a ticket's owner, a message's sender); nothing is ever a letter taken from a name, so
 * two people differ by the name beside the avatar, never by an initial.
 */
export function PersonAvatar({
  kind = "person",
  size = 18,
  className,
}: {
  kind?: "person" | "group" | "system";
  size?: number;
  className?: string;
}) {
  return (
    <Avatar
      aria-hidden
      style={{ width: size, height: size }}
      // The glyph stays half the avatar inside a menu or list row too, whose own rule for a row's
      // icons would otherwise draw it at the row's icon size.
      className={cn("[&_[data-slot=avatar-glyph]]:size-1/2!", className)}
    >
      {kind === "system" ? (
        <AvatarFallback>
          <CogIcon className="size-1/2!" />
        </AvatarFallback>
      ) : (
        <AvatarFallback kind={kind} />
      )}
    </Avatar>
  );
}

/** How a principal that is not an employee is drawn. */
export function personAvatarKind(kind: string): "person" | "group" | "system" {
  return kind === "all" ? "group" : kind === "system" ? "system" : "person";
}
