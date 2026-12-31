/**
 * The conversations this window is deleting while they are on screen. The page goes on to another one
 * when the answer comes, and the server's word that the Session is gone may come before it: until
 * then the page keeps showing what it showed (main-chat-routing.tsx).
 */
export const leaving = new Set<string>();
