// Same-origin return path for the WingClub bookmarklet popup. No secrets.
export const WINGCLUB_ORIGIN = "https://wingclub.center789.com";

const RETURN_PATH = /^\/bo-push\?kind=(deposit|withdraw)&nonce=[A-Za-z0-9_-]{12,80}$/;

/** Only the popup we opened may be restored after login. */
export function isBoPushReturn(value: string) {
  return RETURN_PATH.test(value);
}

/**
 * The router merges this result over the raw query. `next` must always be
 * present so an unrecognized value is cleared instead of kept.
 */
export function unlockSearch(search: Record<string, unknown>): { next?: string | undefined } {
  const nextValue = search["next"];
  if (typeof nextValue === "string" && isBoPushReturn(nextValue)) return { next: nextValue };
  return { next: undefined };
}

/** Preserve kind and nonce when the gate sends the popup to /unlock. */
export function boPushNext(pathname: string, searchStr: string) {
  if (pathname !== "/bo-push") return undefined;
  const search = !searchStr ? "" : searchStr.startsWith("?") ? searchStr : `?${searchStr}`;
  const next = `/bo-push${search}`;
  return isBoPushReturn(next) ? next : undefined;
}
