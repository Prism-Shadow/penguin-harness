/**
 * Hono env and identity row vocabulary shared by HTTP routes and auth middleware.
 */

export interface UserRow {
  userId: string;
  passwordHash: string;
  isAdmin: boolean;
  /** Still using the initial password (seeded / set by an admin); cleared to 0 once the user changes it. */
  passwordIsInitial: boolean;
  /** Nickname shown in place of the id; null = never set. */
  displayName: string | null;
  /** Avatar as a data URL; null = never set. */
  avatar: string | null;
  createdAt: string;
}

export type SessionVia = "password" | "desktop" | "setup" | "remote" | "token";

export type AppEnv = {
  Variables: {
    user: UserRow;
    /** How the current session was established — see {@link SessionVia}. */
    sessionVia: SessionVia;
  };
};
