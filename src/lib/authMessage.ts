/** Shared by browser and server: the exact text a creator signs. */
export function authMessage(action: string, handle: string, issuedAt = new Date().toISOString()) {
  return `HumanInbox\naction: ${action}\nhandle: ${handle}\nissued: ${issuedAt}`;
}
