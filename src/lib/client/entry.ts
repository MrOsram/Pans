/**
 * Entry flow preference.
 *
 * By default the app opens inside the 3D group hall; the dashboard is entered
 * by sitting down on a seat. Users who prefer the dashboard immediately can
 * turn this off in settings (`lalamoz.entry.v1 = "skip"`).
 *
 * `sessionStorage` keeps the "already seated" state per browser tab session, so
 * every fresh visit starts in the hall again.
 */
const PREF_KEY = "lalamoz.entry.v1";
const DONE_KEY = "lalamoz.entry.done.v1";

export function entryEnabled(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== "skip";
  } catch {
    return false;
  }
}

export function setEntryEnabled(on: boolean): void {
  try {
    if (on) localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, "skip");
  } catch {
    /* storage blocked — keep the default */
  }
}

export function hasEntered(): boolean {
  try {
    return sessionStorage.getItem(DONE_KEY) === "1";
  } catch {
    return true;
  }
}

export function markEntered(): void {
  try {
    sessionStorage.setItem(DONE_KEY, "1");
  } catch {
    /* ignore */
  }
}
