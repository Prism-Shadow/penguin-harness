/** UserInfo DTO: public view of a user row (omits passwordHash and unset profile fields). */
export interface UserInfo {
  /** Semantic id, i.e. login name: `^[a-z][a-z0-9_-]{1,31}$`, immutable after creation. */
  userId: string;
  /** Built-in admin (seeded at startup). */
  isAdmin: boolean;
  /** Still using the initial password (seeded/set by admin): frontend prompts the user to change it soon. */
  passwordIsInitial: boolean;
  /**
   * Nickname the account chose (1-32 characters), shown wherever the id would otherwise be.
   * Omitted when unset — every account that predates the Profile page starts without one, and
   * a surface with no value falls back to `userId`.
   */
  displayName?: string;
  /**
   * Avatar as a `data:image/...;base64,` URL, at most 131072 characters. Omitted when unset,
   * and a surface with no value draws the letter placeholder instead.
   */
  avatar?: string;
  createdAt: string;
}
